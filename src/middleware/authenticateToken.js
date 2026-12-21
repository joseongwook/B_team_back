const jwt = require('jsonwebtoken');

const jwtSecret = process.env.JWT_SECRET || process.env.SESSION_SECRET;

const authenticateToken = (req, res, next) => {
    const authorization = req.headers.authorization || '';
    const [scheme, token, ...extra] = authorization.trim().split(/\s+/);
    if (scheme !== 'Bearer' || !token || extra.length > 0) {
        return res.status(401).json({ message: '로그인이 필요합니다.' });
    }

    try {
        const payload = jwt.verify(token, jwtSecret);
        req.auth = {
            uid: Number(payload.sub),
            adminYn: payload.adminYn === 'Y',
        };
        if (!Number.isInteger(req.auth.uid) || req.auth.uid <= 0) {
            return res.status(401).json({ message: '로그인 토큰이 올바르지 않습니다.' });
        }
        return next();
    } catch (_error) {
        return res.status(401).json({ message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' });
    }
};

const requireAdmin = (req, res, next) => {
    if (!req.auth?.adminYn) {
        return res.status(403).json({ message: '관리자 권한이 필요합니다.' });
    }
    return next();
};

module.exports = { authenticateToken, requireAdmin };
