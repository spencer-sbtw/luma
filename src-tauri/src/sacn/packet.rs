//! Passive subset of ANSI E1.31-2018, Table 4-1 and sections 5–7.
//! https://tsp.esta.org/tsp/documents/docs/ANSI_E1-31-2018.pdf

pub(super) struct Data<'a> {
    pub universe: u16,
    pub cid: [u8; 16],
    pub sequence: u8,
    pub terminated: bool,
    pub priority: u8,
    pub name: &'a [u8],
    pub slots: &'a [u8],
}

#[derive(Clone, Copy)]
pub(super) enum Rejection {
    Invalid,
    Preview,
    Synchronized,
    NonDmx,
}

#[cfg(test)]
pub(super) fn parse(bytes: &[u8]) -> Option<Data<'_>> {
    decode(bytes).ok()
}

pub(super) fn decode(bytes: &[u8]) -> Result<Data<'_>, Rejection> {
    if !(126..=638).contains(&bytes.len()) {
        return Err(Rejection::Invalid);
    }
    let word = |i: usize| u16::from_be_bytes([bytes[i], bytes[i + 1]]);
    // All three PDUs run to the end of this single data packet.
    for i in [16, 38, 115] {
        if word(i) != 0x7000 | (bytes.len() - i) as u16 {
            return Err(Rejection::Invalid);
        }
    }
    let universe = word(113);
    if &bytes[..16] != b"\x00\x10\x00\x00ASC-E1.17\x00\x00\x00"
        || bytes[18..22] != 4u32.to_be_bytes()
        || bytes[40..44] != 2u32.to_be_bytes()
        || bytes[108] > 200
        || !(1..=63999).contains(&universe)
        || bytes[117..123] != [2, 0xa1, 0, 0, 0, 1]
        || usize::from(word(123)) != bytes.len() - 125
    {
        return Err(Rejection::Invalid);
    }
    // Diagnose otherwise valid unsupported streams separately. Do not apply their levels.
    if bytes[112] & 0x80 != 0 {
        return Err(Rejection::Preview);
    }
    if word(109) != 0 {
        return Err(Rejection::Synchronized);
    }
    if bytes[125] != 0 {
        return Err(Rejection::NonDmx);
    }
    if bytes.len() == 126 && bytes[112] & 0x40 == 0 {
        return Err(Rejection::Invalid);
    }
    Ok(Data {
        universe,
        cid: bytes[22..38].try_into().map_err(|_| Rejection::Invalid)?,
        sequence: bytes[111],
        terminated: bytes[112] & 0x40 != 0,
        priority: bytes[108],
        name: bytes.split_at(108).0[44..]
            .split(|byte| *byte == 0)
            .next()
            .ok_or(Rejection::Invalid)?,
        slots: &bytes[126..],
    })
}
