import fs from 'fs';
import path from 'path';

const BASE = 'https://spx-proxy.abodarsh911.workers.dev';
const SUBJECT = 7;

let studyDataCache = null;
let answersLevelCache = null;

function loadJsonFromData(fileName) {
  const filePath = path.join(process.cwd(), 'api', 'data', fileName);
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return {};
  }
}

function getStudyData() {
  if (!studyDataCache) studyDataCache = loadJsonFromData('study_data.json');
  return studyDataCache;
}

function getAnswersLevel() {
  if (!answersLevelCache) answersLevelCache = loadJsonFromData('answers_by_level.json');
  return answersLevelCache;
}

function canon(t) {
  if (!t) return '';
  return String(t)
    .replace(/\[\[.*?\]\]/g, '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

function norm(t) {
  return canon(t).replace(/[\s"'`]/g, '').toLowerCase();
}

function findSpxAnswer(questionText) {
  const qClean = canon(questionText);
  const studyData = getStudyData();
  const answersLevel = getAnswersLevel();

  if (studyData.levels) {
    for (const lvl of Object.values(studyData.levels)) {
      for (const q of lvl.questions || []) {
        if (canon(q.question) === qClean) return q.answer || '';
      }
    }
  }

  for (const qs of Object.values(answersLevel)) {
    if (Array.isArray(qs)) {
      for (const item of qs) {
        if (item && typeof item === 'object' && item.answer) {
          if (qClean.length > 20 && qClean.includes(canon(item.answer).slice(0, 30))) {
            return item.answer;
          }
        }
      }
    }
  }
  return null;
}

function matchOption(options, answerText) {
  if (!answerText || !Array.isArray(options)) return null;
  const ansClean = norm(answerText);
  for (const opt of options) {
    if (norm(opt.text) === ansClean) return opt.id;
  }
  for (const opt of options) {
    if (norm(opt.text).includes(ansClean)) return opt.id;
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { action, loginId, password, token: inputToken, item } = req.body || {};

    const headers = {
      accept: 'application/json, text/plain, */*',
      'accept-language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
      'content-type': 'application/json',
      origin: BASE,
      referer: action === 'init' ? `${BASE}/login` : `${BASE}/subjects/${SUBJECT}/curriculum`,
      'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };

    if (inputToken) {
      headers.authorization = `Bearer ${inputToken}`;
    }

    // 1. تسجيل الدخول وجلب المنهج
    if (action === 'init') {
      if (!loginId || !password) {
        return res.status(400).json({ ok: false, error: 'يرجى إدخال كود الطالب وكلمة المرور.' });
      }

      const loginRes = await fetch(`${BASE}/api/v1/auth/login`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ login_id: String(loginId).trim(), password: String(password).trim() }),
      });

      if (!loginRes.ok) {
        const errText = await loginRes.text().catch(() => '');
        return res.status(401).json({
          ok: false,
          error: `فشل الدخول في SPX (Status ${loginRes.status}): ${errText.slice(0, 150) || 'كود الطالب أو كلمة المرور غير صحيحة.'}`,
        });
      }

      const body = await loginRes.json();
      let token = body.token || body.data?.token || null;

      if (!token) {
        const setCookies =
          typeof loginRes.headers.getSetCookie === 'function'
            ? loginRes.headers.getSetCookie()
            : [loginRes.headers.get('set-cookie') || ''];
        for (const c of setCookies) {
          const m = c.match(/learning_token=([^;]+)/);
          if (m) {
            token = m[1];
            break;
          }
        }
      }

      if (!token) {
        return res.status(401).json({ ok: false, error: 'تعذر استخراج جلسة الدخول من SPX.' });
      }

      headers.authorization = `Bearer ${token}`;
      headers.referer = `${BASE}/subjects/${SUBJECT}/curriculum`;

      const curRes = await fetch(`${BASE}/api/v1/subjects/${SUBJECT}/curriculum`, { headers });
      if (!curRes.ok) {
        return res.status(500).json({ ok: false, error: 'تعذر جلب منهج الثقافة المالية.' });
      }
      const curData = await curRes.json();
      const items = [];
      for (const unit of curData.data || []) {
        for (const it of unit.items || []) {
          items.push({
            id: it.id,
            title: it.title || '',
            item_type: it.item_type,
            is_completed: Boolean(it.is_completed),
          });
        }
      }

      return res.status(200).json({ ok: true, token, items });
    }

    // 2. حل عنصر واحد (chapter / review / test)
    if (action === 'solve_item') {
      if (!inputToken || !item?.id) {
        return res.status(400).json({ ok: false, error: 'بيانات غير مكتملة.' });
      }

      if (item.item_type === 'chapter') {
        const dRes = await fetch(`${BASE}/api/v1/chapters/${item.id}/blocks`, { headers });
        if (!dRes.ok) return res.status(200).json({ ok: false, solved: 0, total: 0 });
        const dJson = await dRes.json();
        const blocks = dJson.data?.blocks || [];
        const cleared = new Set(dJson.data?.chapter?.cleared_block_ids || []);
        const questions = blocks.filter((b) => b.type === 'question');

        let solved = 0;
        for (const q of questions) {
          if (cleared.has(q.id)) {
            solved += 1;
            continue;
          }
          for (const opt of q.options || []) {
            const ansRes = await fetch(`${BASE}/api/v1/chapters/${item.id}/answer`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ block_id: q.id, selected_option_id: opt.id, hint_used: 0 }),
            });
            if (ansRes.ok) {
              const ansJson = await ansRes.json();
              const ansData = ansJson.data || {};
              if (ansData.is_correct) {
                solved += 1;
                break;
              }
              if (ansData.correct_option_id) {
                await fetch(`${BASE}/api/v1/chapters/${item.id}/answer`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    block_id: q.id,
                    selected_option_id: ansData.correct_option_id,
                    hint_used: 0,
                  }),
                });
                solved += 1;
                break;
              }
            }
          }
        }

        await fetch(`${BASE}/api/v1/chapters/${item.id}/complete`, { method: 'POST', headers, body: '{}' });
        return res.status(200).json({ ok: true, solved, total: questions.length });
      }

      if (item.item_type === 'review') {
        const r = await fetch(`${BASE}/api/v1/reviews/${item.id}/complete`, {
          method: 'POST',
          headers,
          body: '{}',
        });
        return res.status(200).json({ ok: r.ok, solved: r.ok ? 1 : 0, total: 1 });
      }

      if (item.item_type === 'test') {
        const startRes = await fetch(`${BASE}/api/v1/tests/${item.id}/start`, {
          method: 'POST',
          headers,
          body: '{}',
        });
        if (!startRes.ok) return res.status(200).json({ ok: false, solved: 0, total: 0 });
        const startJson = await startRes.json();
        const data = startJson.data || {};
        const questionsMap = data.questions || {};
        const optionsMap = data.options || {};
        const testQuestions = data.test_questions || [];

        let solved = 0;
        for (const tq of testQuestions) {
          const qText = questionsMap[String(tq.question_id)]?.question_text || '';
          const options = optionsMap[String(tq.question_id)] || [];
          if (!qText || !options.length) continue;

          const ansText = findSpxAnswer(qText);
          const chosenId = (ansText ? matchOption(options, ansText) : null) || options[0].id;
          await fetch(`${BASE}/api/v1/tests/${item.id}/questions/${tq.id}/answer`, {
            method: 'PUT',
            headers,
            body: JSON.stringify({ selected_option_id: chosenId }),
          });
          if (chosenId) solved += 1;
        }

        await fetch(`${BASE}/api/v1/tests/${item.id}/submit`, { method: 'POST', headers, body: '{}' });
        return res.status(200).json({ ok: true, solved, total: testQuestions.length });
      }

      return res.status(200).json({ ok: true, solved: 0, total: 0 });
    }

    return res.status(400).json({ ok: false, error: 'Invalid action' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
