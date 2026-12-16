const db = require('../config/db');

//로그인
exports.getLogin = async (req, res) => {
    const { id, password } = req.body;
    const [rows] = await db.query("SELECT CASE WHEN EXISTS (SELECT 1 FROM customer where email = ? and password = ?) THEN 'TRUE' ELSE 'FALSE' END AS result", [id, password]);

    rows.success = true;
    const [update] = await db.query("UPDATE customer SET joined_at = now() WHERE email = ?", [id]);

    res.json(rows,update);
}
