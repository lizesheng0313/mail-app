// 邮件模块
pub mod discovery;
pub mod imap;
pub mod pop3;
pub mod proxy;
pub mod provider_constants;
pub mod types;

#[cfg(test)]
#[derive(Debug)]
pub(super) struct ProtocolFixture {
    pub replies: std::io::Cursor<Vec<u8>>,
    pub sent: Vec<u8>,
}

#[cfg(test)]
impl ProtocolFixture {
    fn new(replies: impl Into<Vec<u8>>) -> Self {
        Self { replies: std::io::Cursor::new(replies.into()), sent: Vec::new() }
    }
}

#[cfg(test)]
impl std::io::Read for ProtocolFixture {
    fn read(&mut self, bytes: &mut [u8]) -> std::io::Result<usize> {
        self.replies.read(bytes)
    }
}

#[cfg(test)]
impl std::io::Write for ProtocolFixture {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.sent.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> { Ok(()) }
}
