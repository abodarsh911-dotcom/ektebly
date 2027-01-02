import fs from 'fs';
import path from 'path';

const QUREO_BASE = 'https://me-tp.qureo.education';
const dbCache = {};

function loadAnswersDb(contentId) {
  const fileName = contentId === 'javascript_ar' ? 'javascript_final_db.json' : 'max.json';
  if (dbCache[fileName]) return dbCache[fileName];

  const filePath = path.join(process.cwd(), 'api', 'data', fileName);
  if (!fs.existsSync(filePath)) return null;

  const raw = fs.readFileSync(filePath, 'utf-8');
  dbCache[fileName] = JSON.parse(raw);
  return dbCache[fileName];
}

function fixIndentation(code) {
  if (!code || typeof code !== 'string') return code;
  const keywords = ['//', 'console.log', 'let ', 'if ', 'for ', 'function ', 'while '];
  return code
    .split('\n')
    .map((line) => {
      const stripped = line.trim();
      if (!stripped) return '';
      if (keywords.some((k) => stripped.startsWith(k)) && !line.startsWith('  ')) {
        return `  ${stripped}`;
      }
      return line;
    })
    .join('\n');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { token, contentId, chapterId } = req.body || {};
    if (!token || !contentId || !chapterId) {
      return res.status(400).json({ ok: false, error: 'بيانات غير مكتملة.' });
    }

    const db = loadAnswersDb(contentId);
    if (!db) {
      return res.status(500).json({ ok: false, error: 'ملف إجابات المسار غير موجود على السيرفر.' });
    }

    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      origin: QUREO_BASE,
      referer: `${QUREO_BASE}/`,
      cookie: `egy_student_access_token=${token}; student_selected_content_id=${contentId}; _cf_s_path=/contents/chapter/${chapterId}`,
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36',
    };

    const statusRes = await fetch(`${QUREO_BASE}/api/study/students/chapters/${chapterId}`, { headers });
    if (statusRes.ok) {
      const st = await statusRes.json();
      if (st.completed_at && st.best_correct_count > 0) {
        return res.status(200).json({
          ok: true,
          status: 'already_done',
          solved: st.best_correct_count,
          total: st.best_correct_count,
        });
      }
    }

    const lecRes = await fetch(`${QUREO_BASE}/api/study/chapters/${chapterId}`, { headers });
    if (lecRes.ok) {
      const chapData = await lecRes.json();
      const lectures = chapData.lectures || [];
      for (const lec of lectures) {
        await fetch(`${QUREO_BASE}/api/study/students/lectures/${lec.id}`, {
          method: 'PUT',
          headers,
          body: '{}',
        }).catch(() => {});
        await fetch(`${QUREO_BASE}/api/study/students/lectures/${lec.id}/complete`, {
          method: 'PUT',
          headers,
          body: '{}',
        }).catch(() => {});
      }
    }

    const testRes = await fetch(`${QUREO_BASE}/api/study/chapters/${chapterId}/test`, { headers });
    if (testRes.status === 403) {
      return res.status(200).json({ ok: false, status: 'locked', solved: 0, total: 0 });
    }
    if (!testRes.ok) {
      return res.status(200).json({ ok: false, status: 'error', solved: 0, total: 0 });
    }

    const qsData = await testRes.json();
    if (!Array.isArray(qsData) || qsData.length === 0) {
      return res.status(200).json({ ok: false, status: 'error', solved: 0, total: 0 });
    }

    await fetch(`${QUREO_BASE}/api/study/students/chapters/${chapterId}/test`, { method: 'PUT', headers, body: '{}' }).catch(() => {});

    const chapNode = db.chapters?.[String(chapterId)] || {};
    const chapterAnswers = chapNode.answers || chapNode.questions || {};

    let solved = 0;

    for (const q of qsData) {
      const qInfo = q.question || {};
      const qId = String(qInfo.id);
      const qType = qInfo.type;

      let item = chapterAnswers[qId];
      let ans = null;
      if (item && typeof item === 'object' && !Array.isArray(item)) ans = item.answer;
      else if (Array.isArray(item)) ans = item[1];
      else ans = item;

      if (ans == null) {
        if (qType === 'choice' && q.choices?.length) ans = q.choices[0].id;
        else continue;
      }

      if (qType === 'description' && typeof ans === 'string' && contentId === 'javascript_ar') {
        ans = fixIndentation(ans);
      }

      const url =
        qType === 'description'
          ? `${QUREO_BASE}/api/study/students/test-questions/${qId}/answer/description`
          : `${QUREO_BASE}/api/study/students/test-questions/${qId}/answer/choice`;

      const payload = qType === 'description' ? { answer_code: String(ans) } : { choice_id: Number(ans) };

      let ansRes = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(payload) });

      if (!ansRes.ok && qType === 'choice' && Array.isArray(q.choices)) {
        for (const ch of q.choices) {
          const retry = await fetch(url, {
            method: 'PUT',
            headers,
            body: JSON.stringify({ choice_id: Number(ch.id) }),
          });
          if (retry.ok) {
            ansRes = retry;
            break;
          }
        }
      }

      if (ansRes.ok || ansRes.status === 400) {
        solved += 1;
      }
    }

    const finalRes = await fetch(`${QUREO_BASE}/api/study/students/chapters/${chapterId}`, { headers });
    if (finalRes.ok) {
      const st = await finalRes.json();
      if (st.completed_at && st.best_correct_count >= qsData.length) {
        return res.status(200).json({
          ok: true,
          status: 'done',
          solved: st.best_correct_count,
          total: qsData.length,
        });
      }
    }

    return res.status(200).json({
      ok: solved === qsData.length,
      status: solved === qsData.length ? 'done' : 'partial',
      solved,
      total: qsData.length,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, status: 'error', error: err.message });
  }
}
