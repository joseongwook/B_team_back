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
        userCart: userCart.map(item => ({ ...item, pImage: item.pImage })),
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

// 회원가입
exports.join = async (req, res, next) => {

    // 프론트엔드에서 전달받은 회원정보
    const {
        email,
        password,
        user_name,
        tel_no
    } = req.body || {};

    // 필수 입력값 확인
    if (
        !email?.trim() ||
        !password ||
        !user_name?.trim() ||
        !tel_no?.trim()
    ) {
        return res.status(400).json({
            error: '모든 회원정보를 입력해주세요.'
        });
    }

    // 이메일 형식 확인
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email.trim())) {
        return res.status(400).json({
            error: '올바른 이메일을 입력해주세요.'
        });
    }

    // 비밀번호 길이 확인
    if (password.length < 4) {
        return res.status(400).json({
            error: '비밀번호는 네 자 이상이어야 합니다.'
        });
    }

    try {

        // 이메일 중복 확인
        const [emailCheck] = await db.query(
            'SELECT uid FROM customer WHERE email = ?',
            [email.trim()]
        );

        if (emailCheck.length > 0) {
            return res.status(409).json({
                error: '이미 가입된 이메일입니다.'
            });
        }

        // 휴대폰 번호 중복 확인
        const [telCheck] = await db.query(
            'SELECT uid FROM customer WHERE tel_no = ?',
            [tel_no.trim()]
        );

        if (telCheck.length > 0) {
            return res.status(409).json({
                error: '이미 등록된 휴대폰 번호입니다.'
            });
        }

        // 비밀번호 해시 처리
        const hashedPassword = await bcrypt.hash(
            password, 12
        );

        // 회원정보 등록
        const sql = `
            INSERT INTO customer (
                email,
                password,
                user_name,
                tel_no,
                status_id,
                grade_id
            )
            VALUES (?, ?, ?, ?, 1, 1)
        `;

        const [result] = await db.query(sql, [
            email.trim(),
            hashedPassword,
            user_name.trim(),
            tel_no.trim()
        ]);

        // 회원가입 성공
        return res.status(201).json({
            result: 1,
            message: '회원가입이 완료되었습니다.',
            uid: result.insertId
        });

    } catch (err) {

        console.error('회원가입 실패:', err);

        // 중복 데이터 등록 방지
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                error: '이미 등록된 회원정보입니다.'
            });
        }

        return res.status(500).json({
            error: '회원가입 처리 중 오류가 발생했습니다.'
        });
    }
};
