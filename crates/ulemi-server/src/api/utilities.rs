// Local, stateless tools. No model output is interpreted as executable code.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::fmt::Write;

pub(super) fn definitions() -> Vec<Value> {
    let tool = |name: &str, description: &str, properties: Value| {
        let required: Vec<_> = properties.as_object().unwrap().keys().collect();
        json!({"type":"function","function":{"name":name,"description":description,
            "parameters":{"type":"object","properties":properties,"required":required,"additionalProperties":false}}})
    };
    let text = json!({"type":"string","maxLength":8192});
    let unit = json!({"type":"string","enum":UNITS.iter().map(|u| u.0).collect::<Vec<_>>()});
    vec![
        tool(
            "calculate",
            "Evaluate floating-point arithmetic with parentheses, + - * / ^ and postfix % (divide by 100). For a 15% discount on 80 use 80 * (1 - 15%).",
            json!({"expression":{"type":"string","minLength":1,"maxLength":512}}),
        ),
        tool(
            "statistics",
            "Return count, sum, min, max, mean, median and population standard deviation of numeric values.",
            json!({"values":{"type":"array","minItems":1,"maxItems":1000,"items":{"type":"number"}}}),
        ),
        tool(
            "convert_units",
            "Convert compatible units. C, F and K are temperatures. Data sizes are in bytes.",
            json!({"value":{"type":"number"},"from":unit,"to":unit}),
        ),
        tool(
            "format_json",
            "Validate JSON text and return pretty-printed or compact JSON.",
            json!({"text":text,"format":{"type":"string","enum":["pretty","compact"]}}),
        ),
        tool(
            "encode_text",
            "Encode or decode UTF-8 text using standard Base64 or URL component percent encoding. A literal + is not a space.",
            json!({"text":text,"operation":{"type":"string","enum":["base64_encode","base64_decode","url_encode","url_decode"]}}),
        ),
    ]
}

type Checked<T> = Result<T, &'static str>;

pub(super) fn run(name: &str, args: &Value) -> Option<Result<Value, String>> {
    let fields = match name {
        "calculate" | "statistics" => 1,
        "convert_units" => 3,
        "format_json" | "encode_text" => 2,
        _ => return None,
    };
    if args.as_object().is_none_or(|a| a.len() != fields) {
        return Some(Err("Invalid tool arguments".into()));
    }
    Some(execute(name, args).map_err(String::from))
}

fn execute(name: &str, args: &Value) -> Checked<Value> {
    let string = |key: &str| args[key].as_str().ok_or("Expected a string argument");
    match name {
        "calculate" => {
            let input = string("expression")?;
            if input.len() > 512 {
                return Err("Expression exceeds 512 bytes");
            }
            let mut parser = Parser(input.as_bytes());
            let result = parser.expression(0, 0)?;
            if parser.peek().is_some() {
                return Err("Unexpected trailing input");
            }
            return Ok(json!({"result": result}));
        }
        "statistics" => {
            return statistics(args["values"].as_array().ok_or("Expected numeric array")?);
        }
        "convert_units" => {
            let value = args["value"].as_f64().ok_or("Expected numeric value")?;
            let to = string("to")?;
            let result = convert(value, string("from")?, to)?;
            return Ok(json!({"result":result,"unit":to}));
        }
        _ => {}
    }
    let text = string("text")?;
    if text.len() > 8192 {
        return Err("Text exceeds 8192 bytes");
    }
    let output = if name == "format_json" {
        let data: Value = serde_json::from_str(text).map_err(|_| "Invalid JSON")?;
        match string("format")? {
            "compact" => data.to_string(),
            "pretty" => serde_json::to_string_pretty(&data).map_err(|_| "Cannot format JSON")?,
            _ => return Err("Unknown JSON format"),
        }
    } else {
        match string("operation")? {
            "base64_encode" => STANDARD.encode(text),
            "base64_decode" => {
                String::from_utf8(STANDARD.decode(text).map_err(|_| "Invalid Base64")?)
                    .map_err(|_| "Expected UTF-8")?
            }
            "url_encode" => {
                let mut out = String::new();
                for b in text.bytes() {
                    if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                        out.push(char::from(b));
                    } else {
                        write!(out, "%{b:02X}").unwrap();
                    }
                }
                out
            }
            "url_decode" => {
                let mut bytes = text.bytes();
                let mut out = Vec::new();
                while let Some(b) = bytes.next() {
                    if b == b'%' {
                        let mut digit = || {
                            bytes
                                .next()
                                .and_then(|b| char::from(b).to_digit(16))
                                .ok_or("Invalid percent escape")
                        };
                        out.push((digit()? * 16 + digit()?) as u8);
                    } else {
                        out.push(b);
                    }
                }
                String::from_utf8(out).map_err(|_| "Expected UTF-8")?
            }
            _ => return Err("Unknown encoding operation"),
        }
    };
    if output.len() > 24_576 {
        return Err("Formatted text too large");
    }
    Ok(json!({"text":output}))
}

fn finite(value: f64) -> Checked<f64> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err("Undefined or overflowing result")
    }
}

struct Parser<'a>(&'a [u8]);

impl Parser<'_> {
    fn peek(&mut self) -> Option<u8> {
        self.0 = self.0.trim_ascii_start();
        self.0.first().copied()
    }

    fn number(&mut self) -> Checked<f64> {
        let start = self.0;
        while matches!(self.0.first(), Some(b'0'..=b'9' | b'.')) {
            self.0 = &self.0[1..];
        }
        if matches!(self.0.first(), Some(b'e' | b'E')) {
            self.0 = &self.0[1..];
            if matches!(self.0.first(), Some(b'+' | b'-')) {
                self.0 = &self.0[1..];
            }
            while self.0.first().is_some_and(u8::is_ascii_digit) {
                self.0 = &self.0[1..];
            }
        }
        let literal = std::str::from_utf8(&start[..start.len() - self.0.len()])
            .map_err(|_| "Invalid number")?;
        finite(literal.parse().map_err(|_| "Expected a number")?)
    }

    // Precedence climbing. Powers associate right and bind tighter than a leading minus.
    fn expression(&mut self, minimum: u8, depth: u8) -> Checked<f64> {
        if depth > 32 {
            return Err("Expression nested too deeply");
        }
        let first = self.peek();
        let mut left = match first {
            Some(b'(') => {
                self.0 = &self.0[1..];
                let inner = self.expression(0, depth + 1)?;
                if self.peek() != Some(b')') {
                    return Err("Missing closing parenthesis");
                }
                self.0 = &self.0[1..];
                inner
            }
            Some(sign @ (b'-' | b'+')) => {
                self.0 = &self.0[1..];
                let value = self.expression(3, depth + 1)?;
                if sign == b'-' { -value } else { value }
            }
            _ => self.number()?,
        };
        if !matches!(first, Some(b'-' | b'+')) && self.peek() == Some(b'%') {
            self.0 = &self.0[1..];
            left /= 100.0;
        }
        while let Some(op) = self.peek() {
            let precedence = match op {
                b'+' | b'-' => 1,
                b'*' | b'/' => 2,
                b'^' => 3,
                _ => break,
            };
            if precedence < minimum {
                break;
            }
            self.0 = &self.0[1..];
            let right = self.expression(precedence + u8::from(op != b'^'), depth + 1)?;
            left = finite(match op {
                b'+' => left + right,
                b'-' => left - right,
                b'*' => left * right,
                b'/' => left / right,
                _ => left.powf(right),
            })?;
        }
        Ok(left)
    }
}

pub(super) fn statistics(input: &[Value]) -> Checked<Value> {
    let n = input.len();
    if !(1..=1000).contains(&n) {
        return Err("Expected 1–1000 numbers");
    }
    let mut values = Vec::with_capacity(n);
    let (mut sum, mut correction) = (0.0_f64, 0.0);
    for item in input {
        let x = item.as_f64().ok_or("Expected only numbers")?;
        // Neumaier summation keeps small contributions when large terms cancel.
        let next = finite(sum + x)?;
        correction += if sum.abs() >= x.abs() {
            (sum - next) + x
        } else {
            (x - next) + sum
        };
        sum = next;
        values.push(x);
    }
    let sum = finite(sum + correction)?;
    let mean = sum / n as f64;
    let stddev =
        finite(values.iter().fold(0.0_f64, |norm, x| norm.hypot(*x - mean)) / (n as f64).sqrt())?;
    values.sort_unstable_by(f64::total_cmp);
    let median = values[(n - 1) / 2].midpoint(values[n / 2]);
    Ok(
        json!({"count":n,"sum":sum,"min":values[0],"max":values[n-1],"mean":mean,"median":median,"population_stddev":stddev}),
    )
}

// Symbol, dimension, scale, offset. Base value = (value + offset) * scale.
const UNITS: &[(&str, &str, f64, f64)] = &[
    ("m", "length", 1., 0.),
    ("cm", "length", 0.01, 0.),
    ("mm", "length", 0.001, 0.),
    ("km", "length", 1000., 0.),
    ("mi", "length", 1609.344, 0.),
    ("ft", "length", 0.3048, 0.),
    ("in", "length", 0.0254, 0.),
    ("yd", "length", 0.9144, 0.),
    ("m2", "area", 1., 0.),
    ("km2", "area", 1e6, 0.),
    ("ft2", "area", 0.09290304, 0.),
    ("ha", "area", 1e4, 0.),
    ("acre", "area", 4046.8564224, 0.),
    ("kg", "mass", 1., 0.),
    ("g", "mass", 0.001, 0.),
    ("mg", "mass", 0.000001, 0.),
    ("lb", "mass", 0.45359237, 0.),
    ("oz", "mass", 0.028349523125, 0.),
    ("s", "time", 1., 0.),
    ("min", "time", 60., 0.),
    ("h", "time", 3600., 0.),
    ("day", "time", 86400., 0.),
    ("L", "volume", 1., 0.),
    ("mL", "volume", 0.001, 0.),
    ("US_gal", "volume", 3.785411784, 0.),
    ("C", "temperature", 1., 0.),
    ("F", "temperature", 5. / 9., -32.),
    ("K", "temperature", 1., -273.15),
    ("m/s", "speed", 1., 0.),
    ("km/h", "speed", 1. / 3.6, 0.),
    ("mph", "speed", 0.44704, 0.),
    ("B", "bytes", 1., 0.),
    ("kB", "bytes", 1e3, 0.),
    ("MB", "bytes", 1e6, 0.),
    ("GB", "bytes", 1e9, 0.),
    ("KiB", "bytes", 1024., 0.),
    ("MiB", "bytes", 1048576., 0.),
    ("GiB", "bytes", 1073741824., 0.),
];

fn convert(value: f64, from: &str, to: &str) -> Checked<f64> {
    let unit = |name: &str| UNITS.iter().find(|u| u.0 == name).ok_or("Unsupported unit");
    let &(_, dimension, scale, offset) = unit(from)?;
    let &(_, target, factor, shift) = unit(to)?;
    if dimension != target {
        return Err("Incompatible units");
    }
    if matches!(from, "C" | "F" | "K") {
        let zero = match from {
            "C" => -273.15,
            "F" => -459.67,
            _ => 0.0,
        };
        if value < zero {
            return Err("Temperature below absolute zero");
        }
        if value == zero {
            return finite(-273.15 / factor - shift);
        }
    }
    if from == to {
        return Ok(value);
    }
    finite((value + offset) * scale / factor - shift)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(name: &str, args: Value) -> Value {
        run(name, &args).unwrap().unwrap()
    }

    #[test]
    fn closed_schemas_and_strict_arguments() {
        let tools = definitions();
        assert_eq!(tools.len(), 5);
        for tool in tools {
            let f = &tool["function"];
            let params = &f["parameters"];
            assert_eq!(params["additionalProperties"], false);
            assert_eq!(
                params["required"].as_array().unwrap().len(),
                params["properties"].as_object().unwrap().len()
            );
            assert!(
                run(f["name"].as_str().unwrap(), &json!({}))
                    .unwrap()
                    .is_err()
            );
        }
        assert!(
            run("calculate", &json!({"expression":"4","extra":true}))
                .unwrap()
                .is_err()
        );
        assert!(run("other", &Value::Null).is_none());
    }

    #[test]
    fn arithmetic_respects_precedence_and_rejects_invalid_expressions() {
        for (input, want) in [
            (" 80 * (1 - 15%) ", 68.),
            ("2^3^2", 512.),
            ("-2^2 + 10 / 2", 1.),
            ("(-2)^2 + 2^-2", 4.25),
            ("1.2e2 * .5 + (20 + 30)%", 60.5),
        ] {
            assert_eq!(
                call("calculate", json!({"expression":input}))["result"],
                want
            );
        }
        for input in [
            "",
            "1 2",
            "(1+",
            "2()",
            "-1%%",
            "1/0",
            "1e999",
            "(-1)^0.5",
            "1;foo()",
            "1e-",
            "π",
            &"-".repeat(40),
            &"2".repeat(513),
        ] {
            assert!(
                run("calculate", &json!({"expression":input}))
                    .unwrap()
                    .is_err(),
                "{input}"
            );
        }
    }

    #[test]
    fn statistics_are_stable_and_bounded() {
        let values = call("statistics", json!({"values":[3,1,5,1]}));
        assert_eq!(values["median"], 2.);
        assert_eq!(values["mean"], 2.5);
        assert!((values["population_stddev"].as_f64().unwrap() - 2.75_f64.sqrt()).abs() < 1e-12);
        assert_eq!(
            call("statistics", json!({"values":[1e16,1.,-1e16]}))["sum"],
            1.
        );
        for values in [
            json!([]),
            json!(["1"]),
            json!(vec![1; 1001]),
            json!([1e308, 1e308]),
        ] {
            assert!(
                run("statistics", &json!({"values":values}))
                    .unwrap()
                    .is_err()
            );
        }
    }

    #[test]
    fn compatible_units_and_offsets() {
        for (value, from, to, want) in [
            (32., "F", "C", 0.),
            (100., "C", "F", 212.),
            (0., "C", "K", 273.15),
            (36., "km/h", "m/s", 10.),
            (1., "MiB", "B", 1048576.),
        ] {
            let result = call("convert_units", json!({"value":value,"from":from,"to":to}));
            assert!((result["result"].as_f64().unwrap() - want).abs() < 1e-10);
        }
        assert!(convert(2., "ft", "kg").is_err());
        assert!(convert(-1., "K", "C").is_err());
    }

    #[test]
    fn json_and_utf8_transforms_are_checked() {
        let text = "古 + 🚀";
        for operation in ["base64", "url"] {
            let encoded = call(
                "encode_text",
                json!({"text":text,"operation":format!("{operation}_encode")}),
            );
            if operation == "url" {
                assert_eq!(encoded["text"], "%E5%8F%A4%20%2B%20%F0%9F%9A%80");
            }
            let decoded = call(
                "encode_text",
                json!({"text":encoded["text"],"operation":format!("{operation}_decode")}),
            );
            assert_eq!(decoded["text"], text);
        }
        let compact = call(
            "format_json",
            json!({"text":" [1, true] ","format":"compact"}),
        );
        assert_eq!(compact["text"], "[1,true]");
        assert!(
            run("format_json", &json!({"text":"[1,]","format":"pretty"}))
                .unwrap()
                .is_err()
        );
        for (operation, text) in [
            ("url_decode", "%F"),
            ("url_decode", "%FF"),
            ("base64_decode", "!"),
            ("base64_decode", "/w=="),
            ("url_encode", &"a".repeat(8193)),
        ] {
            assert!(
                run("encode_text", &json!({"text":text,"operation":operation}))
                    .unwrap()
                    .is_err()
            );
        }
    }
}
