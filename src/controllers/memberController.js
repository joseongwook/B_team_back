const db = require('../config/db');

//로그인
exports.login = async (req, res, next) => {
    const { id, password } = req.body || {};
    if (!id || !password) {
        return res.status(400).json({ message: '아이디와 비밀번호를 입력해 주세요.' });
    }

    const [authenticatedUsers] = await db.query("SELECT uid, admin_yn AS adminYn FROM customer WHERE email = ? AND password = ? LIMIT 1",[id, password]);

    if (authenticatedUsers.length === 0) {
        return res.status(401).json({ message: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    }

    const authenticatedUser = authenticatedUsers[0];
    const [userInfo] = await db.query(
        "SELECT uid,email,user_name as userName,tel_no as telNo, us.status_id as statusId,us.status_name as statusName,us.status_code as statusCode,ug.grade_id AS gradeId,ug.grade_name as gradeName,ug.grade_code as gradeCode,blacklist_yn as backlistYn,referral_path as referralPath,profile_image as profileImage, search_history_yn as searchHistoryYn, DATE_FORMAT(joined_at, '%Y-%m-%d') as joinedAt, DATE_FORMAT(last_login_at, '%Y-%m-%d') as lastLoginAt, DATE_FORMAT(password_changed_at, '%Y-%m-%d') as passwordChangedDt,DATE_FORMAT(withdrawn_at, '%Y-%m-%d') as withdrawnAt  " +
        "FROM customer cst " +
        "inner join user_status us on cst.status_id = us.status_id " +
        "inner join user_grade ug on cst.grade_id = ug.grade_id " +
        "WHERE cst.uid = ?",
        [authenticatedUser.uid]
    );
    if (userInfo.length === 0) {
        return next(new Error('Authenticated user profile could not be loaded.'));
    }

    const [userCart] = await db.query(
        "SELECT cart_id as cartId, uid, p.p_id as pId, o_id as oId, quantity, selected_yn as selectedYn, created_at as createdAt, updated_at as updatedAt, p.p_name as pName, p_name as pName, category_id as categoryId, manufacturer, rocket_growth_yn as rocketGrowthYn, brand_name as brandName, p_original_price as pOriginalPrice, (select discount_price from product_discount pd where pd.p_id = p.p_id and pd.discount_type ='SALE') as salePrice, (select discount_price from product_discount pd where pd.p_id = p.p_id and pd.discount_type ='SPECIAL') as specialPrice, p_price as pPrice, concat(pi.img_path,pi.img_server_name) as pImage " +
        "FROM product_cart pc " +
        "inner join products p on pc.p_id = p.p_id " +
        "inner join product_images pi on p.p_id = pi.p_id and pi.image_type = 'THUMB' " +
        "WHERE uid = ?",
        [authenticatedUser.uid]
    );

    await db.query('UPDATE customer SET last_login_at = NOW() WHERE uid = ?', [authenticatedUser.uid]);

    const sessionUser = {
        id,
        loggedIn: true,
        adminYn: authenticatedUser.adminYn === 'Y',
        userInfo: userInfo[0],
        userCart
    };

    req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.user = sessionUser;
        req.session.save((saveError) => {
            if (saveError) return next(saveError);
            res.json([{ result: 1 }]);
        });
    });
};

exports.getSession = async (req, res) => {
    if (req.session && req.session.user && req.session.user.loggedIn) {
        return res.json({ isLoggedIn: true, user: req.session.user });
    }
    return res.status(401).json({ isLoggedIn: false, user: null });
};

exports.logout = (req, res, next) => {
    const clearSessionCookie = () => {
        res.clearCookie('connect.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/'
        });
        return res.json({ isLoggedIn: false, user: null });
    };

    if (!req.session) {
        return clearSessionCookie();
    }

    req.session.destroy((err) => {
        if (err) return next(err);
        return clearSessionCookie();
    });
};
exports.join = async (req, res, next) => {
    return false;
}