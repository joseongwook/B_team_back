const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');

const jwtSecret = process.env.JWT_SECRET || process.env.SESSION_SECRET;
const isBcryptHash = (value) => /^\$2[aby]\$\d\d\$/.test(value || '');

const getUserData = async (uid) => {
    const [userInfo] = await db.query(
        `SELECT cst.uid, cst.email, cst.user_name AS userName, cst.tel_no AS telNo,
                us.status_id AS statusId, us.status_name AS statusName, us.status_code AS statusCode,
                ug.grade_id AS gradeId, ug.grade_name AS gradeName, ug.grade_code AS gradeCode,
                cst.blacklist_yn AS blacklistYn, cst.referral_path AS referralPath,
                cst.profile_image AS profileImage, cst.search_history_yn AS searchHistoryYn,
                DATE_FORMAT(cst.joined_at, '%Y-%m-%d') AS joinedAt,
                DATE_FORMAT(cst.last_login_at, '%Y-%m-%d') AS lastLoginAt,
                DATE_FORMAT(cst.password_changed_at, '%Y-%m-%d') AS passwordChangedDt,
                DATE_FORMAT(cst.withdrawn_at, '%Y-%m-%d') AS withdrawnAt,
                cst.admin_yn AS adminYn
         FROM customer cst
         INNER JOIN user_status us ON cst.status_id = us.status_id
         INNER JOIN user_grade ug ON cst.grade_id = ug.grade_id
         WHERE cst.uid = ? AND cst.withdrawn_at IS NULL AND us.status_code = 'ACTIVE' LIMIT 1`,
        [uid]
    );
    if (userInfo.length === 0) return null;

    const [userCart] = await db.query(
        `SELECT pc.cart_id AS cartId, pc.uid, p.p_id AS pId, pc.o_id AS oId,
                pc.quantity, pc.selected_yn AS selectedYn, pc.created_at AS createdAt,
                pc.updated_at AS updatedAt, p.p_name AS pName, p.category_id AS categoryId,
                p.manufacturer, p.rocket_growth_yn AS rocketGrowthYn, p.brand_name AS brandName,
                p.p_original_price AS pOriginalPrice,
                (SELECT discount_price FROM product_discount pd
                 WHERE pd.p_id = p.p_id AND pd.discount_type = 'SALE' LIMIT 1) AS salePrice,
                (SELECT discount_price FROM product_discount pd
                 WHERE pd.p_id = p.p_id AND pd.discount_type = 'SPECIAL' LIMIT 1) AS specialPrice,
                p.p_price AS pPrice, CONCAT(pi.img_path, pi.img_server_name) AS pImage
         FROM product_cart pc
         INNER JOIN products p ON pc.p_id = p.p_id
         INNER JOIN product_images pi ON p.p_id = pi.p_id AND pi.image_type = 'THUMB'
         WHERE pc.uid = ?`,
        [uid]
    );

    return {
        id: userInfo[0].email,
        loggedIn: true,
        adminYn: userInfo[0].adminYn === 'Y',
        userInfo: userInfo[0],
        userCart,
    };
};

exports.login = async (req, res) => {
    const { id, password } = req.body || {};
    if (typeof id !== 'string' || typeof password !== 'string' || !id.trim() || !password) {
        return res.status(400).json({ message: '아이디와 비밀번호를 입력해 주세요.' });
    }

    const [users] = await db.query(
        `SELECT c.uid, c.email, c.password AS password_hash, c.admin_yn AS adminYn
         FROM customer c JOIN user_status us ON us.status_id = c.status_id
         WHERE c.email = ? AND c.withdrawn_at IS NULL AND us.status_code = 'ACTIVE' LIMIT 1`,
        [id.trim()]
    );
    if (users.length === 0) {
        return res.status(401).json({ message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }

    const authenticatedUser = users[0];
    const storedPassword = authenticatedUser.password_hash || '';
    const passwordMatches = isBcryptHash(storedPassword)
        ? await bcrypt.compare(password, storedPassword)
        : password === storedPassword;
    if (!passwordMatches) {
        return res.status(401).json({ message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }

    if (!isBcryptHash(storedPassword)) {
        const passwordHash = await bcrypt.hash(password, 12);
        await db.query(
            'UPDATE customer SET password = ?, password_changed_at = NOW() WHERE uid = ?',
            [passwordHash, authenticatedUser.uid]
        );
    }

    await db.query('UPDATE customer SET last_login_at = NOW() WHERE uid = ?', [authenticatedUser.uid]);

    const user = await getUserData(authenticatedUser.uid);
    if (!user) {
        return res.status(401).json({ message: '사용자 정보를 불러오지 못했습니다.' });
    }

    const token = jwt.sign(
        { sub: String(authenticatedUser.uid), adminYn: authenticatedUser.adminYn },
        jwtSecret,
        { expiresIn: '24h' }
    );
    return res.json({
        token,
        isLoggedIn: true,
        adminYn: user.adminYn,
        user,
    });
};

exports.getCurrentUser = async (req, res) => {
    const user = await getUserData(req.auth.uid);
    if (!user) {
        return res.status(401).json({ isLoggedIn: false, user: null });
    }
    return res.json({
        isLoggedIn: true,
        adminYn: user.adminYn,
        user,
    });
};

exports.join = async (_req, res) => res.status(501).json({ message: '회원가입 기능은 아직 제공되지 않습니다.' });
