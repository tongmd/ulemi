// Work from the user's original rows, never from numeric data retyped by a model.
use super::*;
use std::collections::BTreeMap;

pub(super) fn pasted(prompt: &str) -> Option<Value> {
    let prompt = prompt.trim().trim_end_matches("```").trim_end();
    let header = prompt.lines().find(|s| s.contains(['\t', ',']))?;
    let delimiter = if header.contains('\t') { b'\t' } else { b',' };
    let mut csv = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .has_headers(false)
        .trim(csv::Trim::All)
        .from_reader(&prompt.as_bytes()[prompt.find(header)?..]);
    let mut rows = vec![];
    for row in csv.records() {
        let row = row.ok()?;
        if row.len() < 2 || row.len() > 100 || rows.len() >= 1001 {
            return None;
        }
        rows.push(json!(row.iter().collect::<Vec<_>>()));
    }
    (rows.len() > 1).then(|| json!({"values":rows}))
}

pub(super) fn tool() -> Value {
    connections::tool(
        "analyze_table",
        "Compute summary statistics directly from the supplied CSV/TSV or a single previously read Google Sheets range. Use exact header names for the numeric column and optional group_by column. Report missing values separately. Do not transcribe rows.",
        &["column", "group_by"],
        &["column"],
    )
}

pub(super) fn analyze(
    table: Option<&Value>,
    args: &Value,
    guide: Option<String>,
) -> Result<Value, String> {
    let mut result = summarize(
        table.ok_or("Provide one complete table with a header row.")?,
        args,
    )?;
    if let Some(guide) = guide {
        result["analysis_reference"] = json!(guide);
    }
    Ok(result)
}

fn summarize(table: &Value, args: &Value) -> Result<Value, &'static str> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Columns {
        column: String,
        group_by: Option<String>,
    }
    let selection: Columns = serde_json::from_value(args.clone()).map_err(|_| "Invalid columns")?;
    if table["truncated"] == true {
        return Err("Incomplete rows. Select a smaller range.");
    }
    let rows = table["values"].as_array().ok_or("Missing table")?;
    let (first, rows) = rows.split_first().ok_or("Empty table")?;
    let headers = first.as_array().ok_or("Missing headers")?;
    let index = |name: &str| {
        let mut indices = headers.iter().enumerate().filter(|(_, v)| *v == name);
        let (i, _) = indices.next().ok_or("Column not found")?;
        if name.trim().is_empty() || indices.next().is_some() {
            return Err("Missing or duplicate column name");
        }
        Ok(i)
    };
    let column = index(&selection.column)?;
    let by = selection.group_by.as_deref().map(index).transpose()?;
    let mut groups = BTreeMap::<String, (Vec<Value>, usize)>::new();
    for row in rows {
        if !row.is_array() {
            return Err("Invalid table row");
        }
        let label = by.map_or(&Value::Null, |i| &row[i]);
        let (values, missing) = groups.entry(label.to_string()).or_default();
        match &row[column] {
            Value::Null => *missing += 1,
            Value::String(s) if s.trim().is_empty() => *missing += 1,
            Value::String(s) => {
                let num = s
                    .trim()
                    .parse::<f64>()
                    .map_err(|_| "Expected plain numbers")?;
                if !num.is_finite() {
                    return Err("Invalid number");
                }
                values.push(json!(num));
            }
            n if n.is_number() => values.push(n.clone()),
            _ => return Err("Expected a numeric column"),
        }
    }
    if groups.len() > 40 {
        return Err("Use at most 40 groups");
    }
    let mut out = vec![];
    for (label, (values, missing)) in groups {
        let stats = if values.is_empty() {
            json!({"count":0})
        } else {
            utilities::statistics(&values)?
        };
        let group: Value = serde_json::from_str(&label).map_err(|_| "Invalid group")?;
        out.push(json!({"group":group,"missing":missing,"stats":stats}));
    }
    Ok(
        json!({"range":table["range"],"column":selection.column,"group_by":selection.group_by,"rows":rows.len(),"groups":out}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_optional_model_fields_only() {
        let mut args = json!({"column":"数量","group_by":""});
        connections::normalize(&[tool()], "analyze_table", &mut args);
        let data = pasted("插件,数量\n应用,9\n技能,2\n接口,2\n待移植,64").unwrap();
        assert_eq!(
            summarize(&data, &args).unwrap()["groups"][0]["stats"]["sum"],
            77.0
        );
        let mut q = json!({"query":"","calendar_id":"","from":null,"to":"","extra":""});
        connections::normalize(&google::definitions(), "calendar_search", &mut q);
        assert_eq!(q, json!({"query":"","extra":""}));
        assert!(google::plan("calendar_search", &q).is_err());
    }
    #[test]
    fn preserve_quoted_groups_nulls_and_zeroes() {
        let data = pasted("各地合计\n城市,金额\n\"甲,乙\",3\n丙,\n\"甲,乙\",0\n丙,-4").unwrap();
        let a = summarize(&data, &json!({"column":"金额","group_by":"城市"})).unwrap();
        assert_eq!(a["rows"], 4);
        assert_eq!(a["groups"][0]["missing"], 1);
        assert_eq!(a["groups"][0]["stats"]["sum"], -4.0);
        assert_eq!(a["groups"][1]["group"], "甲,乙");
        assert_eq!(a["groups"][1]["stats"]["count"], 2);
        assert_eq!(a["groups"][1]["stats"]["mean"], 1.5);
        assert!(pasted("city,total\nBad,1,2").is_none());
        assert!(pasted("No table, only prose.").is_none());
    }
    #[test]
    fn incomplete_or_ambiguous_sheet_never_becomes_a_total() {
        let args = json!({"column":"n"});
        let mut source = json!({"range":"Data!A1:B3","values":[["item","n"],["a",7],["b"]]});
        let result = summarize(&source, &args).unwrap();
        for data in [source.clone(), source["values"].clone()] {
            let cells = google::output("sheets_read", data);
            assert_eq!(
                summarize(&cells, &args).unwrap()["groups"],
                result["groups"]
            );
        }
        assert_eq!(result["groups"][0]["missing"], 1);
        assert_eq!(result["groups"][0]["stats"]["sum"], 7.0);
        source["truncated"] = json!(true);
        assert!(summarize(&source, &args).is_err());
        for input in ["x\tn\ny\tNaN", "x\tn\ny\tbad", "n\tn\ny\t3"] {
            assert!(summarize(&pasted(input).unwrap(), &args).is_err());
        }
    }
}
