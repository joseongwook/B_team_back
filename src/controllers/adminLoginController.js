const db = require('../config/db');

//로그인
exports.adminLogin = async (req, res, next) => {
    const { id, password } = req.body || {};
    if (!id || !password) {
        return res.status(400).json({ message: '아이디와 비밀번호를 입력해 주세요.' });
    }

    const [rows] = await db.query(
        "SELECT CASE WHEN EXISTS (SELECT 1 FROM customer WHERE email = ? AND password = ? AND admin_yn = 'Y') THEN 'TRUE' ELSE 'FALSE' END AS result",
        [id, password]
    );

    if (rows[0].result !== "TRUE") {
        return res.status(401).json(rows);
    }

    await db.query('UPDATE customer SET joined_at = NOW() WHERE email = ?', [id]);

    req.session.admin = true;
    req.session.user = { id,loggedIn: true };
    req.session.save((err) => {
        if (err) return next(err);
        res.json(rows);
    });

};
exports.adminSession = async (req, res, next) => {
    if (req.session.admin && req.session.user.loggedIn) {
        return res.json({ isLoggedIn: true, user: req.session.user });
    }
    res.status(401).json({ isLoggedIn: false, user: null });
}