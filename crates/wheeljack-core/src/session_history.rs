use super::*;

pub(crate) type SessionChunk = (u64, Vec<u8>);
pub(crate) type SessionChunkPage = (Vec<SessionChunk>, usize, bool);

pub(crate) fn load_session_history(
    db: &Connection,
    limit: i64,
) -> Result<Vec<SessionHistoryItemDto>> {
    let mut stmt = db.prepare(
        "SELECT
           s.id,
           s.node_id,
           COALESCE(NULLIF(s.node_title, ''), n.title, '') AS node_title,
           s.adapter_id,
           s.cwd,
           s.status,
           s.intent,
           s.started_at,
           s.ended_at,
           (
             SELECT COUNT(*)
             FROM session_chunks c
             WHERE c.session_id = s.id
           ) AS chunk_count,
           canvas.project_id
         FROM sessions s
         LEFT JOIN nodes n ON n.id = s.node_id
         LEFT JOIN canvases canvas ON canvas.id = n.canvas_id
         ORDER BY COALESCE(s.started_at, s.created_at) DESC
         LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![limit], |row| {
        Ok(SessionHistoryItemDto {
            id: row.get(0)?,
            node_id: row.get(1)?,
            node_title: row.get(2)?,
            adapter_id: row.get(3)?,
            cwd: row.get(4)?,
            status: row.get(5)?,
            intent: row.get(6)?,
            started_at: row.get(7)?,
            ended_at: row.get(8)?,
            chunk_count: row.get(9)?,
            project_id: row.get(10)?,
            transcript_preview: String::new(),
        })
    })?;
    let mut sessions = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    for session in &mut sessions {
        session.transcript_preview = load_session_preview(db, &session.id)?;
    }
    Ok(sessions)
}

pub(crate) fn load_session_chunks(db: &Connection, session_id: &str) -> Result<Vec<Vec<u8>>> {
    let mut stmt = db.prepare_cached(
        "SELECT data FROM session_chunks
         WHERE session_id = ?1
         ORDER BY seq ASC",
    )?;
    let rows = stmt.query_map(params![session_id], |row| row.get::<_, Vec<u8>>(0))?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(crate) fn load_session_chunk_page(
    db: &Connection,
    session_id: &str,
    before_seq: Option<u64>,
    from_seq: Option<u64>,
    limit: usize,
) -> Result<SessionChunkPage> {
    let total = db.query_row(
        "SELECT COUNT(*) FROM session_chunks WHERE session_id = ?1",
        params![session_id],
        |row| row.get::<_, usize>(0),
    )?;
    let mut statement = db.prepare_cached(if from_seq.is_some() {
        "SELECT seq, data FROM session_chunks
         WHERE session_id = ?1 AND seq >= ?2
         ORDER BY seq ASC, id ASC LIMIT ?3"
    } else {
        "SELECT seq, data FROM session_chunks
         WHERE session_id = ?1 AND (?2 IS NULL OR seq < ?2)
         ORDER BY seq DESC, id DESC LIMIT ?3"
    })?;
    let rows = statement.query_map(
        params![session_id, from_seq.or(before_seq), limit + 1],
        |row| Ok((row.get::<_, u64>(0)?, row.get::<_, Vec<u8>>(1)?)),
    )?;
    let mut chunks = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    let has_more = chunks.len() > limit;
    chunks.truncate(limit);
    if from_seq.is_none() {
        chunks.reverse();
    }
    Ok((chunks, total, has_more))
}

pub(crate) fn load_session_preview(db: &Connection, session_id: &str) -> Result<String> {
    let mut stmt = db.prepare_cached(
        "SELECT data FROM session_chunks
         WHERE session_id = ?1
         ORDER BY seq DESC
         LIMIT 3",
    )?;
    let rows = stmt.query_map(params![session_id], |row| row.get::<_, Vec<u8>>(0))?;
    let mut chunks = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    chunks.reverse();
    Ok(trim_preview(&decode_visible_chunks(&chunks), 260))
}

pub(crate) fn decode_chunks(chunks: &[Vec<u8>]) -> String {
    let mut decoded = String::with_capacity(chunks.iter().map(Vec::len).sum());
    for chunk in chunks {
        decoded.push_str(&String::from_utf8_lossy(chunk));
    }
    decoded
}

pub(crate) fn decode_visible_chunks(chunks: &[Vec<u8>]) -> String {
    chunks
        .iter()
        .filter_map(|chunk| {
            let text = String::from_utf8_lossy(chunk);
            visible_terminal_transcript_chunk(&text)
        })
        .collect::<Vec<_>>()
        .join("")
}

pub(crate) fn decode_session_chunk_page(chunks: &[SessionChunk], visible: bool) -> String {
    if visible {
        return chunks
            .iter()
            .filter_map(|(_, chunk)| {
                let text = String::from_utf8_lossy(chunk);
                visible_terminal_transcript_chunk(&text)
            })
            .collect::<Vec<_>>()
            .join("");
    }
    let mut decoded = String::with_capacity(chunks.iter().map(|(_, chunk)| chunk.len()).sum());
    for (_, chunk) in chunks {
        decoded.push_str(&String::from_utf8_lossy(chunk));
    }
    decoded
}

pub(crate) fn contains_coordination_prompt_bytes(bytes: &[u8]) -> bool {
    contains_coordination_prompt_text(&String::from_utf8_lossy(bytes))
}

pub(crate) fn contains_coordination_prompt_text(value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    value.contains(COORDINATION_PROMPT_HEADER) || value.contains(LEGACY_COORDINATION_PROMPT_HEADER)
}

pub(crate) fn coordination_visible_line(value: &str) -> Option<String> {
    if !contains_coordination_prompt_text(value) {
        let trimmed = value.trim();
        return (!trimmed.is_empty()).then(|| trimmed.to_string());
    }
    let lower = value.to_ascii_lowercase();
    let marker = "user instruction:";
    let marker_index = lower.rfind(marker)?;
    let visible = value[marker_index + marker.len()..].trim();
    (!visible.is_empty()).then(|| visible.to_string())
}

pub(crate) fn search_session_history(
    db: &Connection,
    query: &str,
) -> Result<Vec<SessionSearchResultDto>> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    search_chunks(db, query, true).or_else(|_| search_chunks(db, query, false))
}

fn search_chunks(
    db: &Connection,
    query: &str,
    full_text: bool,
) -> Result<Vec<SessionSearchResultDto>> {
    // FTS tokenization folds accents and punctuation. Mark its actual span instead
    // of looking for the literal query, which could match a different word.
    let marker = Uuid::now_v7().to_string();
    let (data, source, predicate) = if full_text {
        (
            "highlight(session_chunks_fts, 1, ?2, ?2)",
            "session_chunks_fts JOIN session_chunks c ON c.id = session_chunks_fts.rowid",
            "session_chunks_fts MATCH ?1",
        )
    } else {
        (
            "c.data",
            "session_chunks c",
            "instr(lower(CAST(c.data AS TEXT)), lower(?1)) > 0",
        )
    };
    let mut stmt = db.prepare(&format!(
        "SELECT s.id, s.node_id, COALESCE(NULLIF(s.node_title, ''), n.title, ''),
                s.adapter_id, s.cwd, s.status, s.started_at, c.seq, {data}
         FROM {source}
         JOIN sessions s ON s.id = c.session_id
         LEFT JOIN nodes n ON n.id = s.node_id
         WHERE {predicate}
         ORDER BY COALESCE(s.started_at, s.created_at) DESC, c.seq ASC
         LIMIT 200"
    ))?;
    let mut rows = if full_text {
        let phrase = format!("\"{}\"", query.replace('"', "\"\""));
        stmt.query(params![phrase, marker])?
    } else {
        stmt.query([query])?
    };
    let mut seen_sessions = HashSet::new();
    let mut results = Vec::new();
    while let Some(row) = rows.next()? {
        let session_id: String = row.get(0)?;
        if seen_sessions.contains(&session_id) {
            continue;
        }
        let adapter_id: String = row.get(3)?;
        let mut chunk = if full_text {
            row.get::<_, String>(8)?
        } else {
            String::from_utf8_lossy(&row.get::<_, Vec<u8>>(8)?).into_owned()
        };
        if adapter_id == "generic-shell" {
            let Some(visible) = visible_terminal_transcript_chunk(&chunk) else {
                continue;
            };
            // A hit inside the hidden header can interrupt recognition of the header.
            if full_text && contains_coordination_prompt_text(&visible.replace(&marker, "")) {
                continue;
            }
            chunk = visible;
        }
        let (index, length) = if full_text {
            let Some((prefix, rest)) = chunk.split_once(&marker) else {
                continue;
            };
            let Some((hit, _)) = rest.split_once(&marker) else {
                continue;
            };
            let span = (prefix.len(), hit.len());
            chunk = chunk.replace(&marker, "");
            span
        } else {
            let Some(index) = chunk.to_ascii_lowercase().find(&query.to_ascii_lowercase()) else {
                continue;
            };
            (index, query.len())
        };
        seen_sessions.insert(session_id.clone());
        results.push(SessionSearchResultDto {
            session_id,
            node_id: row.get(1)?,
            node_title: row.get(2)?,
            adapter_id,
            cwd: row.get(4)?,
            status: row.get(5)?,
            started_at: row.get(6)?,
            match_seq: row.get(7)?,
            match_offset: chunk[..index].encode_utf16().count(),
            match_text: chunk[index..index + length].to_string(),
            snippet: make_snippet(&chunk, index, length),
        });
        if results.len() >= 50 {
            break;
        }
    }
    Ok(results)
}

pub(crate) fn trim_preview(value: &str, max_chars: usize) -> String {
    let cleaned = value.replace('\r', "").trim().to_string();
    if cleaned.chars().count() <= max_chars {
        return cleaned;
    }
    let mut preview = cleaned.chars().take(max_chars).collect::<String>();
    preview.push_str("...");
    preview
}

fn make_snippet(value: &str, byte_index: usize, query_len: usize) -> String {
    let start = value[..byte_index]
        .char_indices()
        .rev()
        .nth(90)
        .map(|(index, _)| index)
        .unwrap_or(0);
    let end_target = byte_index.saturating_add(query_len).saturating_add(180);
    let end = value
        .char_indices()
        .find(|(index, _)| *index >= end_target)
        .map(|(index, _)| index)
        .unwrap_or(value.len());
    trim_preview(&value[start..end], 300)
}
