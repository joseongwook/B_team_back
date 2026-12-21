const db = require('../config/db');
const bcrypt = require('bcryptjs');

exports.getLogin = async (req, res) => {
    const { id, password } = req.body || {};
    if (typeof id !== 'string' || typeof password !== 'string' || !id.trim() || !password) {
        return res.status(400).json({ result: false, message: '아이디와 비밀번호를 입력해 주세요.' });
    }

    const [users] = await db.query(
        'SELECT uid, password as password_hash FROM customer WHERE email = ? LIMIT 1',
        [id.trim()]
    );
    if (users.length === 0) {
        return res.status(401).json({ result: false, message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }

    const { uid, password_hash: passwordHash } = users[0];
    const isHashed = /^\$2[aby]\$\d\d\$/.test(passwordHash || '');
    const isValid = isHashed
        ? await bcrypt.compare(password, passwordHash)
        : password === passwordHash;
    if (!isValid) {
        return res.status(401).json({ result: false, message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }

    if (!isHashed) {
        await db.query(
            'UPDATE customer SET password = ?, password_changed_at = NOW() WHERE uid = ?',
            [await bcrypt.hash(password, 12), uid]
        );
    }
    await db.query('UPDATE customer SET last_login_at = NOW() WHERE uid = ?', [uid]);
    return res.json({ result: true });
};
