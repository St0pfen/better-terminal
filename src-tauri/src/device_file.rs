//! Byte transfer between a remote SFTP stream and a device file.
//!
//! The web side passes URIs from the dialog plugin: `content://` on Android
//! (SAF), `file://` or plain paths elsewhere. Host code uses `std::fs`; the
//! Android `content://` path goes through JNI `ContentResolver`.

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};

pub trait DeviceFileRead: Send {
    fn read_chunk(&mut self, buf: &mut [u8]) -> Result<usize, String>;
}

pub trait DeviceFileWrite: Send {
    fn write_chunk(&mut self, data: &[u8]) -> Result<(), String>;
    /// Flush and close; must be called when all chunks are written.
    fn finish(&mut self) -> Result<(), String>;
}

/// Decode a `file://` URI or plain path into a local filesystem path.
/// Non-file URI schemes (e.g. `content://`) are rejected on the host.
pub fn uri_to_path(uri: &str) -> Result<String, String> {
    if let Some(rest) = uri.strip_prefix("file://") {
        let path = if let Some(after) = rest.strip_prefix("localhost/") {
            format!("/{after}")
        } else {
            rest.to_string()
        };
        return percent_decode(&path);
    }
    if uri.contains("://") {
        return Err(format!("unsupported URI scheme: {uri}"));
    }
    Ok(uri.to_string())
}

fn hex_value(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|_| "URI path is not valid UTF-8".to_string())
}

struct HostReader(File);

impl DeviceFileRead for HostReader {
    fn read_chunk(&mut self, buf: &mut [u8]) -> Result<usize, String> {
        self.0
            .read(buf)
            .map_err(|e| format!("failed to read local file: {e}"))
    }
}

struct HostWriter {
    file: Option<File>,
}

impl DeviceFileWrite for HostWriter {
    fn write_chunk(&mut self, data: &[u8]) -> Result<(), String> {
        let file = self
            .file
            .as_mut()
            .ok_or_else(|| "local file already closed".to_string())?;
        file.write_all(data)
            .map_err(|e| format!("failed to write local file: {e}"))
    }

    fn finish(&mut self) -> Result<(), String> {
        if let Some(mut file) = self.file.take() {
            file.flush()
                .map_err(|e| format!("failed to flush local file: {e}"))?;
            file.sync_all().ok();
        }
        Ok(())
    }
}

fn open_host_reader(path: &str) -> Result<Box<dyn DeviceFileRead>, String> {
    let file = File::open(path).map_err(|e| format!("failed to open {path}: {e}"))?;
    Ok(Box::new(HostReader(file)))
}

fn open_host_writer(path: &str) -> Result<Box<dyn DeviceFileWrite>, String> {
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)
        .map_err(|e| format!("failed to open {path}: {e}"))?;
    Ok(Box::new(HostWriter { file: Some(file) }))
}

#[cfg(not(target_os = "android"))]
pub fn open_reader(uri: &str) -> Result<Box<dyn DeviceFileRead>, String> {
    let path = uri_to_path(uri)?;
    open_host_reader(&path)
}

#[cfg(not(target_os = "android"))]
pub fn open_writer(uri: &str) -> Result<Box<dyn DeviceFileWrite>, String> {
    let path = uri_to_path(uri)?;
    open_host_writer(&path)
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use std::sync::mpsc::{channel, Receiver};
    use std::thread;

    use jni::objects::{JObject, JValue};
    use jni::JNIEnv;

    fn jni_err(e: impl std::fmt::Display) -> String {
        format!("android file access failed: {e}")
    }

    fn check_exception(env: &mut JNIEnv<'_>, context: &str) -> Result<(), String> {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
            return Err(format!("android file access failed: {context}"));
        }
        Ok(())
    }

    fn with_context_env<R>(
        f: impl FnOnce(&mut JNIEnv<'_>, &JObject<'_>) -> Result<R, String>,
    ) -> Result<R, String> {
        let ctx = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ctx.vm() as *mut jni::sys::JavaVM) }.map_err(jni_err)?;
        let mut guard = vm.attach_current_thread().map_err(jni_err)?;
        let env: &mut JNIEnv<'_> = &mut guard;
        // Process-wide global ref owned by ndk_context: never drop/delete it.
        let context = unsafe { JObject::from_raw(ctx.context() as jni::sys::jobject) };
        let result = f(env, &context);
        std::mem::forget(context);
        result
    }

    fn open_content_stream<'local>(
        env: &mut JNIEnv<'local>,
        context: &JObject<'_>,
        uri: &str,
        method: &str,
    ) -> Result<JObject<'local>, String> {
        let resolver = env
            .call_method(
                context,
                "getContentResolver",
                "()Landroid/content/ContentResolver;",
                &[],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        check_exception(env, "getContentResolver")?;

        let juri_str = env.new_string(uri).map_err(jni_err)?;
        let juri = env
            .call_static_method(
                "android/net/Uri",
                "parse",
                "(Ljava/lang/String;)Landroid/net/Uri;",
                &[JValue::from(&juri_str)],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        check_exception(env, "Uri.parse")?;

        let JValue::Object(juri_obj) = JValue::from(&juri) else {
            unreachable!()
        };
        let stream = env
            .call_method(
                &resolver,
                method,
                "(Landroid/net/Uri;)Ljava/io/InputStream;",
                &[JValue::Object(juri_obj)],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        check_exception(env, method)?;
        Ok(stream)
    }

    fn open_content_output_stream<'local>(
        env: &mut JNIEnv<'local>,
        context: &JObject<'_>,
        uri: &str,
    ) -> Result<JObject<'local>, String> {
        let resolver = env
            .call_method(
                context,
                "getContentResolver",
                "()Landroid/content/ContentResolver;",
                &[],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        check_exception(env, "getContentResolver")?;

        let juri_str = env.new_string(uri).map_err(jni_err)?;
        let juri = env
            .call_static_method(
                "android/net/Uri",
                "parse",
                "(Ljava/lang/String;)Landroid/net/Uri;",
                &[JValue::from(&juri_str)],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        check_exception(env, "Uri.parse")?;

        let JValue::Object(juri_obj) = JValue::from(&juri) else {
            unreachable!()
        };
        let stream = env
            .call_method(
                &resolver,
                "openOutputStream",
                "(Landroid/net/Uri;)Ljava/io/OutputStream;",
                &[JValue::Object(juri_obj)],
            )
            .map_err(jni_err)?
            .l()
            .map_err(jni_err)?;
        // openOutputStream can return null for bad URIs; call_method on a null
        // object would fail later, so reject early.
        if stream.is_null() {
            return Err("android file access failed: openOutputStream returned null".into());
        }
        check_exception(env, "openOutputStream")?;
        Ok(stream)
    }

    struct ChannelReader {
        rx: Receiver<Result<Vec<u8>, String>>,
        buf: Vec<u8>,
        pos: usize,
    }

    impl DeviceFileRead for ChannelReader {
        fn read_chunk(&mut self, buf: &mut [u8]) -> Result<usize, String> {
            if self.pos >= self.buf.len() {
                match self.rx.recv() {
                    Ok(Ok(chunk)) => {
                        self.buf = chunk;
                        self.pos = 0;
                    }
                    Ok(Err(e)) => return Err(e),
                    Err(_) => return Ok(0),
                }
                if self.buf.is_empty() {
                    return Ok(0);
                }
            }
            let n = (self.buf.len() - self.pos).min(buf.len());
            buf[..n].copy_from_slice(&self.buf[self.pos..self.pos + n]);
            self.pos += n;
            Ok(n)
        }
    }

    fn open_content_reader(uri: &str) -> Result<Box<dyn DeviceFileRead>, String> {
        let uri = uri.to_string();
        let (tx, rx) = channel::<Result<Vec<u8>, String>>();
        thread::spawn(move || {
            let result = (|| -> Result<(), String> {
                with_context_env(|env, context| {
                    let stream = open_content_stream(env, context, &uri, "openInputStream")?;
                    if stream.is_null() {
                        return Err("android file access failed: openInputStream returned null".into());
                    }
                    let jbuf = env.new_byte_array(64 * 1024).map_err(jni_err)?;
                    loop {
                        let n = env
                            .call_method(&stream, "read", "([B)I", &[JValue::from(&jbuf)])
                            .map_err(jni_err)?
                            .i()
                            .map_err(jni_err)?;
                        check_exception(env, "InputStream.read")?;
                        if n < 0 {
                            break;
                        }
                        if n == 0 {
                            continue;
                        }
                        let mut region = vec![0i8; n as usize];
                        env.get_byte_array_region(&jbuf, 0, &mut region)
                            .map_err(jni_err)?;
                        let bytes: Vec<u8> = region.into_iter().map(|b| b as u8).collect();
                        if tx.send(Ok(bytes)).is_err() {
                            break;
                        }
                    }
                    let _ = env.call_method(&stream, "close", "()V", &[]);
                    Ok(())
                })
            })();
            if let Err(e) = result {
                let _ = tx.send(Err(e));
            }
        });
        Ok(Box::new(ChannelReader {
            rx,
            buf: Vec::new(),
            pos: 0,
        }))
    }

    struct ChannelWriter {
        tx: Option<std::sync::mpsc::Sender<Vec<u8>>>,
        done: Option<Receiver<Result<(), String>>>,
        thread: Option<thread::JoinHandle<()>>,
    }

    impl DeviceFileWrite for ChannelWriter {
        fn write_chunk(&mut self, data: &[u8]) -> Result<(), String> {
            let tx = self
                .tx
                .as_ref()
                .ok_or_else(|| "android output stream already closed".to_string())?;
            tx.send(data.to_vec())
                .map_err(|_| "android file writer stopped".to_string())
        }

        fn finish(&mut self) -> Result<(), String> {
            self.tx.take();
            if let Some(handle) = self.thread.take() {
                let _ = handle.join();
            }
            if let Some(done) = self.done.take() {
                return done.recv().unwrap_or_else(|_| Ok(()));
            }
            Ok(())
        }
    }

    fn open_content_writer(uri: &str) -> Result<Box<dyn DeviceFileWrite>, String> {
        let uri = uri.to_string();
        let (tx, rx) = channel::<Vec<u8>>();
        let (done_tx, done_rx) = channel::<Result<(), String>>();
        let handle = thread::spawn(move || {
            let result = (|| -> Result<(), String> {
                with_context_env(|env, context| {
                    let stream = open_content_output_stream(env, context, &uri)?;
                    while let Ok(mut data) = rx.recv() {
                        if data.is_empty() {
                            continue;
                        }
                        let region: Vec<i8> = data.drain(..).map(|b| b as i8).collect();
                        let jarr = env.new_byte_array(region.len() as i32).map_err(jni_err)?;
                        env.set_byte_array_region(&jarr, 0, &region)
                            .map_err(jni_err)?;
                        env.call_method(
                            &stream,
                            "write",
                            "([BII)V",
                            &[
                                JValue::from(&jarr),
                                JValue::Int(0),
                                JValue::Int(region.len() as i32),
                            ],
                        )
                        .map_err(jni_err)?;
                        check_exception(env, "OutputStream.write")?;
                    }
                    env.call_method(&stream, "close", "()V", &[])
                        .map_err(jni_err)?;
                    check_exception(env, "OutputStream.close")?;
                    Ok(())
                })
            })();
            let _ = done_tx.send(result);
        });
        Ok(Box::new(ChannelWriter {
            tx: Some(tx),
            done: Some(done_rx),
            thread: Some(handle),
        }))
    }

    pub fn open_reader(uri: &str) -> Result<Box<dyn DeviceFileRead>, String> {
        if uri.starts_with("content://") {
            return open_content_reader(uri);
        }
        let path = uri_to_path(uri)?;
        open_host_reader(&path)
    }

    pub fn open_writer(uri: &str) -> Result<Box<dyn DeviceFileWrite>, String> {
        if uri.starts_with("content://") {
            return open_content_writer(uri);
        }
        let path = uri_to_path(uri)?;
        open_host_writer(&path)
    }
}

#[cfg(target_os = "android")]
pub use android::{open_reader, open_writer};
