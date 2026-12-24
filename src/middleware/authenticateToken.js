const db = require('../config/db');
const jwt = require('jsonwebtoken');

const jwtSecret = process.env.JWT_SECRET || process.env.SESSION_SECRET;

const authenticateToken = async (req, res, next) => {
    const authorization = req.headers.authorization || '';
    const [scheme, token, ...extra] = authorization.trim().split(/\s+/);
    if (scheme !== 'Bearer' || !token || extra.length > 0) {
        return res.status(401).json({ message: '로그인이 필요합니다.' });
    }

    let uid;
    try {
        uid = Number(jwt.verify(token, jwtSecret).sub);
        if (!Number.isSafeInteger(uid) || uid <= 0) {
            return res.status(401).json({ message: '로그인 토큰이 올바르지 않습니다.' });
        }
    } catch (_error) {
        return res.status(401).json({ message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' });
    }
    const [[member]] = await db.query(
        `SELECT c.admin_yn AS adminYn
         FROM customer c JOIN user_status us ON us.status_id = c.status_id
         WHERE c.uid = ? AND c.withdrawn_at IS NULL AND us.status_code = 'ACTIVE'`,
        [uid]
    );
    if (!member) return res.status(401).json({ message: '사용할 수 없는 계정입니다.' });
    req.auth = { uid, adminYn: member.adminYn === 'Y' };
    return next();
};

const requireAdmin = (req, res, next) => {
    if (!req.auth?.adminYn) {
        return res.status(403).json({ message: '관리자 권한이 필요합니다.' });
    }
    return next();
};

module.exports = { authenticateToken, requireAdmin };
