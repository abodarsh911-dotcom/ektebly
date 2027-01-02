export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { studentId, password } = req.body || {};
    if (!studentId || !password) {
      return res.status(400).json({ ok: false, error: 'يرجى إدخال كود الطالب وكلمة المرور.' });
    }

    const portalUrl = 'https://me-portal.qureo.education/oauth2/password-login';
    const response = await fetch(portalUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://me-portal.qureo.education',
        referer: 'https://me-portal.qureo.education/',
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        student_id: String(studentId).trim(),
        password: String(password).trim(),
      }),
    });

    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie') || ''];

    let token = null;
    for (const cookieStr of setCookies) {
      const match = cookieStr.match(/egy_student_access_token=([^;]+)/);
      if (match) {
        token = match[1];
        break;
      }
      const genericMatch = cookieStr.match(/([a-zA-Z0-9_]*access_token)=([^;]+)/);
      if (genericMatch) {
        token = genericMatch[2];
        break;
      }
    }

    if (!token) {
      return res.status(401).json({
        ok: false,
        error: 'كود الطالب أو كلمة المرور غير صحيحة.',
      });
    }

    return res.status(200).json({ ok: true, token });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: 'تعذر الاتصال بمنصة Qureo حالياً، حاول مرة أخرى.',
    });
  }
}
