//! Offline dmXLAN 4.0 XML subset. Only consume attributes at verified paths.

use super::{Node, Port, Position, Preview, ShowImporter};
use quick_xml::{
    events::{BytesStart, Event},
    Reader, XmlVersion,
};
use std::collections::BTreeMap;

pub struct Dmxlan;

const INVALID: &str = "Invalid or incomplete dmXLAN XML.";
const LIMIT: &str = "The dmXLAN document exceeds preview limits.";
const VERSION: &str = "Expected a dmXLAN XML document with version 4.0.";

fn valid_char(c: char) -> bool {
    matches!(c, '\t' | '\r' | '\n') || c >= ' ' && !matches!(c, '\u{fffe}' | '\u{ffff}')
}

fn valid_name(name: &str) -> bool {
    name.starts_with(|c: char| c == '_' || c.is_alphabetic())
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

fn warn(messages: &mut Vec<String>, message: &str) {
    if messages.len() < 32 && !messages.iter().any(|m| m == message) {
        messages.push(message.into());
    }
}

type Fields = BTreeMap<String, String>;

// Element and attribute names have already passed length and character checks.
// Never echo unknown attribute values, which can contain private notes.
fn warn_attributes(messages: &mut Vec<String>, element: &str, attrs: &Fields) {
    for key in attrs.keys() {
        if messages.len() >= 32 {
            break;
        }
        warn(messages, &format!("Ignored attribute {element}.{key}."));
    }
}

fn fields(tag: &BytesStart<'_>) -> Result<Fields, &'static str> {
    let mut fields = Fields::new();
    for attr in tag.attributes() {
        let attr = attr.map_err(|_| INVALID)?;
        if fields.len() >= 128 || attr.key.0.len() > 128 || attr.value.len() > 65536 {
            return Err(LIMIT);
        }
        if !valid_name(attr.key.0) || attr.key.0 == "xmlns" || attr.value.contains('<') {
            return Err(INVALID);
        }
        let value = attr
            .normalized_value(XmlVersion::Implicit1_0)
            .map_err(|_| INVALID)?;
        if !value.chars().all(valid_char) {
            return Err(INVALID);
        }
        fields.insert(attr.key.0.to_owned(), value.into_owned());
    }
    Ok(fields)
}

fn take(fields: &mut Fields, key: &str) -> String {
    fields.remove(key).unwrap_or_default()
}

#[derive(Clone, Copy)]
enum Element {
    Root,
    Items,
    Item,
    Plan,
    Ports,
    Port,
    Leaf,
    Skip,
}

#[derive(Default)]
struct Document {
    preview: Preview,
    root_seen: bool,
    items_seen: bool,
    generic_seen: bool,
    plan_seen: bool,
    information_seen: bool,
    position_seen: bool,
    primary_seen: bool,
}

impl Document {
    fn open(
        &mut self,
        parent: Option<Element>,
        tag: &BytesStart<'_>,
    ) -> Result<Element, &'static str> {
        let name = tag.name().0;
        if name.len() > 128 || !valid_name(name) {
            return Err(INVALID);
        }
        let mut attrs = fields(tag)?;
        let warnings = &mut self.preview.warnings;
        let element = match (parent, name) {
            (None, "dmXLAN") if !self.root_seen && take(&mut attrs, "version") == "4.0" => {
                self.root_seen = true;
                Element::Root
            }
            (None, _) => return Err(VERSION),
            (Some(Element::Root), "NetworkItems") if !self.items_seen => {
                self.items_seen = true;
                Element::Items
            }
            (Some(Element::Root), "NetworkItems") => return Err(INVALID),
            (Some(Element::Root), section) => {
                warn(
                    warnings,
                    match section {
                        "Universes" => {
                            "Universe catalogue and numeric protocol codes are unsupported."
                        }
                        "UsedFixtures" => "Embedded fixture library data is unsupported.",
                        "Groups" => "Fixture groups are unsupported.",
                        "Fixtures" => "Fixture patches are unsupported.",
                        _ => "Additional show sections are unsupported.",
                    },
                );
                return Ok(Element::Skip);
            }
            (Some(Element::Items), "NetworkItem") => {
                if self.preview.nodes.len() >= 512 {
                    return Err(LIMIT);
                }
                self.preview.nodes.push(Node::default());
                self.generic_seen = false;
                self.plan_seen = false;
                self.information_seen = false;
                self.position_seen = false;
                Element::Item
            }
            (Some(Element::Items), _) => {
                warn(warnings, "Unrecognised network entries were skipped.");
                return Ok(Element::Skip);
            }
            (Some(Element::Skip), _) => return Ok(Element::Skip),
            (Some(parent), name) => return self.node_field(parent, name, attrs),
        };
        warn_attributes(warnings, name, &attrs);
        Ok(element)
    }

    fn node_field(
        &mut self,
        parent: Element,
        name: &str,
        mut attrs: Fields,
    ) -> Result<Element, &'static str> {
        let node = self.preview.nodes.last_mut().ok_or(INVALID)?;
        // The inventory can retain 512 nodes across multiple files.
        let max_bytes = match parent {
            Element::Ports | Element::Port => 64,
            _ => 1024,
        };
        if attrs.values().any(|value| value.len() > max_bytes) {
            return Err(LIMIT);
        }
        let result = match (parent, name) {
            (Element::Item, "Generic") => {
                if self.generic_seen {
                    return Err(INVALID);
                }
                self.generic_seen = true;
                node.name = take(&mut attrs, "Name");
                node.ip = take(&mut attrs, "IP_Address");
                node.model = take(&mut attrs, "Item_Type");
                node.label = take(&mut attrs, "Description");
                for field in ["Location", "Note", "Ethercon_2_IP"] {
                    if !take(&mut attrs, field).is_empty() {
                        warn(
                            &mut node.issues,
                            &format!("Ignored attribute Generic.{field}."),
                        );
                    }
                }
                Element::Leaf
            }
            (Element::Item, "Plan_view") => {
                if self.plan_seen {
                    return Err(INVALID);
                }
                self.plan_seen = true;
                node.plan_color = attrs.remove("Color");
                Element::Plan
            }
            (Element::Plan, "Position") => {
                if self.position_seen {
                    return Err(INVALID);
                }
                self.position_seen = true;
                match (
                    take(&mut attrs, "x").parse::<f64>(),
                    take(&mut attrs, "y").parse::<f64>(),
                ) {
                    (Ok(x), Ok(y)) if x.is_finite() && y.is_finite() => {
                        node.position = Some(Position { x, y })
                    }
                    _ => warn(&mut node.issues, "Invalid source position was skipped."),
                }
                Element::Leaf
            }
            (Element::Item, "Port") => Element::Ports,
            (Element::Ports, key) if key.starts_with("Port_") => {
                if node.ports.len() >= 64 {
                    return Err(LIMIT);
                }
                let number = key[5..].parse::<u16>().map_err(|_| INVALID)?;
                if number == 0 {
                    return Err(INVALID);
                }
                self.primary_seen = false;
                node.ports.push(Port {
                    number,
                    direction: take(&mut attrs, "Type"),
                    mode: take(&mut attrs, "Mode"),
                    rdm: take(&mut attrs, "RDM"),
                    ..Port::default()
                });
                Element::Port
            }
            (Element::Port, "Primary") => {
                if self.primary_seen {
                    return Err(INVALID);
                }
                self.primary_seen = true;
                let port = node.ports.last_mut().ok_or(INVALID)?;
                port.protocol = take(&mut attrs, "UniverseType");
                port.universe = take(&mut attrs, "UniverseID");
                Element::Leaf
            }
            (Element::Item, "Node_Information") => {
                if self.information_seen {
                    return Err(INVALID);
                }
                self.information_seen = true;
                node.lock = attrs.remove("Lock");
                node.node_generation = attrs.remove("Node_Generation");
                node.backlight = attrs.remove("Backlight");
                Element::Leaf
            }
            (Element::Ports | Element::Port, _) => {
                warn(
                    &mut node.issues,
                    "Additional port settings or routes are unsupported.",
                );
                return Ok(Element::Skip);
            }
            _ => {
                warn(
                    &mut node.issues,
                    "Additional node settings are unsupported.",
                );
                return Ok(Element::Skip);
            }
        };
        warn_attributes(&mut node.issues, name, &attrs);
        Ok(result)
    }
}

impl ShowImporter for Dmxlan {
    fn preview(&self, xml: &str) -> Result<Preview, &'static str> {
        if xml.len() > 2 * 1024 * 1024 {
            return Err(LIMIT);
        }
        if !xml.chars().all(valid_char) {
            return Err(INVALID);
        }
        let mut reader = Reader::from_str(xml);
        reader.config_mut().enable_all_checks(true);
        reader.config_mut().expand_empty_elements = true;
        let mut document = Document::default();
        let mut stack = Vec::new();
        for index in 0..200_000 {
            match reader.read_event().map_err(|_| INVALID)? {
                Event::Decl(decl) if index == 0 => {
                    if decl.version().map_err(|_| INVALID)? != "1.0"
                        || decl
                            .encoding()
                            .transpose()
                            .map_err(|_| INVALID)?
                            .is_some_and(|s| !s.eq_ignore_ascii_case("utf-8"))
                    {
                        return Err("Only UTF-8 XML 1.0 documents are supported.");
                    }
                }
                Event::Start(tag) => {
                    if stack.len() >= 64 {
                        return Err(LIMIT);
                    }
                    stack.push(document.open(stack.last().copied(), &tag)?);
                }
                Event::End(_) => {
                    if matches!(stack.pop().ok_or(INVALID)?, Element::Item)
                        && !document.generic_seen
                    {
                        warn(
                            &mut document.preview.nodes.last_mut().ok_or(INVALID)?.issues,
                            "Missing Generic node settings.",
                        );
                    }
                }
                Event::Text(t) | Event::Comment(t) if t.len() > 512 * 1024 => return Err(LIMIT),
                Event::CData(t) if t.len() > 512 * 1024 => return Err(LIMIT),
                Event::Text(t) if t.contains("]]>") => return Err(INVALID),
                Event::Text(t) if t.trim().is_empty() => {}
                Event::Comment(_) => {}
                Event::Eof if stack.is_empty() && document.root_seen => {
                    if document.preview.nodes.is_empty() {
                        warn(
                            &mut document.preview.warnings,
                            "No supported network entries found.",
                        );
                    }
                    return Ok(document.preview);
                }
                Event::Text(_) | Event::CData(_) if !stack.is_empty() => {
                    warn(
                        &mut document.preview.warnings,
                        "Text and embedded content were ignored.",
                    );
                }
                Event::GeneralRef(reference) if !stack.is_empty() => {
                    if !matches!(&*reference, "lt" | "gt" | "apos" | "amp" | "quot")
                        && !reference
                            .resolve_char_ref()
                            .map_err(|_| INVALID)?
                            .is_some_and(valid_char)
                    {
                        return Err(INVALID);
                    }
                    warn(
                        &mut document.preview.warnings,
                        "Text and embedded content were ignored.",
                    );
                }
                _ => return Err(INVALID),
            }
        }
        Err(LIMIT)
    }
}

#[cfg(test)]
mod tests;
