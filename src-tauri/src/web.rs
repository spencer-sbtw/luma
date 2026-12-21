//! Loopback-only HTTP/1.1. Each connection carries exactly one bounded request.
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

pub struct WebHost {
    pub url: String,
    pub token: String,
    tickets: Tickets,
    _lifetime: Arc<()>,
}

type Assets = dyn Fn(&str) -> Option<(String, Vec<u8>)> + Send + Sync;
type Plan = dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync;
type Scenes = dyn Fn(Value) -> Result<Value, String> + Send + Sync;
type Tickets = Arc<Mutex<Option<SignInTicket>>>;

struct SignInTicket {
    code: String,
    expires: Instant,
}

struct Server {
    host: String,
    bearer: String,
    tickets: Tickets,
    assets: Box<Assets>,
    plan: Box<Plan>,
    scenes: Box<Scenes>,
}

fn random_token() -> Result<String, &'static str> {
    let mut entropy = [0; 32];
    getrandom::fill(&mut entropy).map_err(|_| "Cannot generate an access code")?;
    Ok(entropy.iter().fold(String::new(), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    }))
}

impl WebHost {
    // Only the desktop can request a ticket. Issuing a new one invalidates any older link.
    pub fn sign_in_link(&self) -> Result<String, String> {
        let code = random_token()?;
        let link = format!("{}/#luma-connect={code}", self.url);
        *self.tickets.lock().map_err(|_| "Sign-in unavailable")? = Some(SignInTicket {
            code,
            expires: Instant::now() + Duration::from_secs(90),
        });
        Ok(link)
    }

    pub fn start(
        assets: impl Fn(&str) -> Option<(String, Vec<u8>)> + Send + Sync + 'static,
        scenes: impl Fn(Value) -> Result<Value, String> + Send + Sync + 'static,
        plan: impl Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static,
    ) -> Result<Self, String> {
        let token = random_token()?;
        let tickets = Tickets::default();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 8080))
            .or_else(|_| TcpListener::bind((Ipv4Addr::LOCALHOST, 0)))
            .map_err(|_| "Cannot bind local web interface")?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let host = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .to_string();
        let url = format!("http://{host}");
        let server = Arc::new(Server {
            host,
            bearer: format!("Bearer {token}"),
            tickets: tickets.clone(),
            assets: Box::new(assets),
            plan: Box::new(plan),
            scenes: Box::new(scenes),
        });
        let lifetime = Arc::new(());
        let listener = Arc::new(listener);
        for _ in 0..4 {
            let live = Arc::downgrade(&lifetime);
            let server = server.clone();
            let listener = listener.clone();
            thread::Builder::new()
                .name("luma-web".into())
                .spawn(move || {
                    while live.strong_count() > 0 {
                        match listener.accept() {
                            Ok((mut stream, addr)) if addr.ip().is_loopback() => {
                                let _ = server.respond(&mut stream);
                            }
                            _ => thread::sleep(Duration::from_millis(20)),
                        }
                    }
                })
                .map_err(|e| e.to_string())?;
        }
        Ok(Self {
            url,
            token,
            tickets,
            _lifetime: lifetime,
        })
    }
}

const MAX_HEADER: usize = 8192;
const MAX_BODY: usize = 16384;
type Failure = (&'static str, &'static str);
const INVALID: Failure = ("400 Bad Request", "Invalid request");
const DENIED: Failure = ("403 Forbidden", "Access denied");
const MISSING: Failure = ("404 Not Found", "Unknown resource");

impl Server {
    fn respond(&self, stream: &mut TcpStream) -> io::Result<()> {
        let timeout = Some(Duration::from_secs(2));
        stream.set_nonblocking(false)?;
        stream.set_write_timeout(timeout)?;
        stream.set_read_timeout(timeout)?;
        let (status, mime, body) = match self.handle(BufReader::new(&*stream)) {
            Ok(response) => response,
            Err((status, error)) => (
                status,
                "application/json".into(),
                json!({"error": error}).to_string().into_bytes(),
            ),
        };
        write!(stream, "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n\r\n", body.len())?;
        stream.write_all(&body)
    }

    fn dispatch(&self, action: Value) -> (&'static str, String, Vec<u8>) {
        let (status, data) = match (self.scenes)(action) {
            Ok(value) => ("200 OK", value),
            Err(error) => ("400 Bad Request", json!({"error":error})),
        };
        (
            status,
            "application/json".into(),
            data.to_string().into_bytes(),
        )
    }

    fn handle(&self, mut reader: impl BufRead) -> Result<(&'static str, String, Vec<u8>), Failure> {
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut bytes = Vec::new();
        loop {
            if Instant::now() > deadline || bytes.len() >= MAX_HEADER {
                return Err(INVALID);
            }
            let n = (&mut reader)
                .take((MAX_HEADER - bytes.len()) as u64)
                .read_until(b'\n', &mut bytes)
                .map_err(|_| INVALID)?;
            if n == 0 || !bytes.ends_with(b"\r\n") {
                return Err(INVALID);
            }
            if bytes.ends_with(b"\r\n\r\n") {
                break;
            }
        }
        let mut lines = std::str::from_utf8(&bytes[..bytes.len() - 4])
            .map_err(|_| INVALID)?
            .split("\r\n");
        let mut request = lines.next().ok_or(INVALID)?.split(' ');
        let method = request.next().ok_or(INVALID)?;
        let path = request.next().ok_or(INVALID)?;
        if request.next() != Some("HTTP/1.1") || request.next().is_some() {
            return Err(INVALID);
        }
        let mut headers = HashMap::new();
        for line in lines {
            let (key, value) = line.split_once(':').ok_or(INVALID)?;
            if key.is_empty()
                || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                || value.contains(['\r', '\n', '\0'])
                || headers
                    .insert(key.to_ascii_lowercase(), value.trim())
                    .is_some()
            {
                return Err(INVALID);
            }
        }
        if headers.get("host").copied() != Some(self.host.as_str())
            || headers
                .get("origin")
                .is_some_and(|v| *v != format!("http://{}", self.host))
        {
            return Err(DENIED);
        }
        if headers.contains_key("transfer-encoding") {
            return Err(INVALID);
        }
        if method == "POST" && path == "/api/v1/session" {
            let origin = format!("http://{}", self.host);
            if headers.get("origin").copied() != Some(origin.as_str())
                || headers.get("content-length").is_some_and(|v| *v != "0")
            {
                return Err(DENIED);
            }
            let code = headers
                .get("authorization")
                .and_then(|v| v.strip_prefix("Bearer "))
                .ok_or(DENIED)?;
            let mut current = self.tickets.lock().map_err(|_| DENIED)?;
            if !current
                .as_ref()
                .is_some_and(|ticket| ticket.expires > Instant::now() && ticket.code == code)
            {
                return Err(DENIED);
            }
            *current = None;
            let token = self.bearer.strip_prefix("Bearer ").ok_or(DENIED)?;
            return Ok((
                "200 OK",
                "application/json".into(),
                json!({"token": token}).to_string().into_bytes(),
            ));
        }
        let plan_id = path.strip_prefix("/api/v1/plan/");
        if method == "GET"
            && !matches!(path, "/api/v1/plot" | "/api/v1/levels" | "/api/v1/venue")
            && plan_id.is_none()
        {
            let name = match path {
                "/" | "/index.html" => "index.html",
                _ if path.starts_with("/assets/")
                    && !path.contains("..")
                    && path
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b)) =>
                {
                    &path[1..]
                }
                _ => return Err(MISSING),
            };
            return (self.assets)(name)
                .map(|(mime, body)| ("200 OK", mime, body))
                .ok_or(MISSING);
        }
        if headers.get("authorization").copied() != Some(self.bearer.as_str()) {
            return Err(DENIED);
        }
        if method == "GET" {
            if let Some(id) = plan_id {
                let valid_id = id.len() == 36
                    && id.bytes().enumerate().all(|(i, b)| {
                        if matches!(i, 8 | 13 | 18 | 23) {
                            b == b'-'
                        } else {
                            b.is_ascii_digit() || (b'a'..=b'f').contains(&b)
                        }
                    });
                if !valid_id {
                    return Err(MISSING);
                }
                return (self.plan)(id)
                    .map(|bytes| ("200 OK", "application/pdf".into(), bytes))
                    .ok_or(MISSING);
            }
            if path == "/api/v1/plot" {
                return Ok(self.dispatch(json!({"op":"plot"})));
            }
            if path == "/api/v1/levels" {
                return Ok(self.dispatch(json!({"op":"levels"})));
            }
            if path == "/api/v1/venue" {
                return Ok(self.dispatch(json!({"op":"venue"})));
            }
        }
        if method != "POST" || path != "/api/v1/scenes" {
            return Err(MISSING);
        }
        let content_type = headers
            .get("content-type")
            .ok_or(INVALID)?
            .split(';')
            .next()
            .ok_or(INVALID)?;
        if !content_type.trim().eq_ignore_ascii_case("application/json") {
            return Err(INVALID);
        }
        let len = headers
            .get("content-length")
            .ok_or(INVALID)?
            .parse::<usize>()
            .map_err(|_| INVALID)?;
        if len > MAX_BODY {
            return Err(("413 Content Too Large", "Request too large"));
        }
        let mut body = vec![0; len];
        let mut remaining = body.as_mut_slice();
        while !remaining.is_empty() {
            if Instant::now() > deadline {
                return Err(INVALID);
            }
            let n = reader.read(remaining).map_err(|_| INVALID)?;
            if n == 0 {
                return Err(INVALID);
            }
            remaining = &mut remaining[n..];
        }
        let action = serde_json::from_slice(&body).map_err(|_| INVALID)?;
        Ok(self.dispatch(action))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const REQUEST: &str = "POST /api/v1/scenes HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nAuthorization: Bearer test\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}";

    fn server() -> Server {
        Server {
            host: "127.0.0.1:8080".into(),
            bearer: "Bearer test".into(),
            tickets: Tickets::default(),
            assets: Box::new(|name| Some(("text/html".into(), name.as_bytes().to_vec()))),
            scenes: Box::new(Ok),
            plan: Box::new(|id| {
                (id == "00000000-0000-4000-8000-000000000001").then(|| b"%PDF-1.7".to_vec())
            }),
        }
    }

    #[test]
    fn only_authorized_same_origin_commands_are_dispatched() {
        let s = server();
        assert_eq!(s.handle(REQUEST.as_bytes()).unwrap().2, b"{}");
        let plot = "GET /api/v1/plot HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nAuthorization: Bearer test\r\n\r\n";
        assert_eq!(s.handle(plot.as_bytes()).unwrap().2, br#"{"op":"plot"}"#);
        assert!(s
            .handle(plot.replace("test", "invalid").as_bytes())
            .is_err());
        for invalid in [
            REQUEST.replace("test", "wrong"),
            REQUEST.replace("127.0.0.1", "attacker.example"),
            REQUEST.replace("Host:", "Origin: https://example.com\r\nHost:"),
            REQUEST.replace("Host:", "Host: localhost\r\nHost:"),
            REQUEST.replace("Host:", "Transfer-Encoding: chunked\r\nHost:"),
            REQUEST.replace("Length: 2", "Length: 99999"),
            REQUEST.replace("{}", "{"),
            REQUEST.replace("application/json", "text/plain"),
            REQUEST.replace("Host:", &"X".repeat(MAX_HEADER)),
        ] {
            assert!(s.handle(invalid.as_bytes()).is_err());
        }
    }

    #[test]
    fn link_ticket_is_loopback_origin_bound_expiring_and_one_use() {
        let s = server();
        let expiry = Instant::now() + Duration::from_secs(90);
        *s.tickets.lock().unwrap() = Some(SignInTicket {
            code: "invite".into(),
            expires: expiry,
        });
        let base = "POST /api/v1/session HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nOrigin: http://127.0.0.1:8080\r\nAuthorization: Bearer invite\r\nContent-Length: 0\r\n\r\n";
        for invalid in [
            base.replace("http://127.0.0.1:8080", "http://localhost:8080"),
            base.replace("Origin: http://127.0.0.1:8080\r\n", ""),
            base.replace("Bearer invite", "Bearer test"),
            REQUEST.replace("Bearer test", "Bearer invite"),
        ] {
            assert!(s.handle(invalid.as_bytes()).is_err());
        }
        assert_eq!(s.handle(base.as_bytes()).unwrap().2, br#"{"token":"test"}"#);
        assert!(s.handle(base.as_bytes()).is_err());
        *s.tickets.lock().unwrap() = Some(SignInTicket {
            code: "invite".into(),
            expires: Instant::now(),
        });
        assert!(s.handle(base.as_bytes()).is_err());
    }

    #[test]
    fn venue_and_current_plan_require_the_existing_credentials() {
        let s = server();
        let get = |path: &str, headers: &str| {
            s.handle(
                format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:8080\r\n{headers}\r\n").as_bytes(),
            )
        };
        let path = "/api/v1/plan/00000000-0000-4000-8000-000000000001";
        let auth = "Authorization: Bearer test\r\n";
        assert!(get(path, "").is_err());
        assert!(get("/api/v1/venue", "").is_err());
        assert_eq!(get("/api/v1/venue", auth).unwrap().2, br#"{"op":"venue"}"#);
        assert_eq!(get(path, auth).unwrap().1, "application/pdf");
        assert!(get(
            path,
            "Authorization: Bearer test\r\nOrigin: http://other.local\r\n"
        )
        .is_err());
        assert!(get("/api/v1/plan/../sample.pdf", auth).is_err());
        assert!(get("/api/v1/plan/00000000-0000-4000-8000-000000000002", auth).is_err());
    }

    #[test]
    fn only_static_assets_are_public() {
        let s = server();
        let get = |path: &str| {
            s.handle(format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:8080\r\n\r\n").as_bytes())
        };
        assert_eq!(get("/").unwrap().2, b"index.html");
        assert_eq!(get("/assets/index.js").unwrap().2, b"assets/index.js");
        for path in ["/api/v1/scenes", "/assets/../secret", "/assets/%2e%2e/file"] {
            assert!(get(path).is_err());
        }
    }
}
