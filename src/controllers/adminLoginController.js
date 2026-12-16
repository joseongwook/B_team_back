const db = require('../config/db');

//로그인
exports.adminLogin = async (req, res, next) => {
    const { id, password } = req.body || {};
    if (!id || !password) {
        return res.status(400).json({ message: '아이디와 비밀번호를 입력해 주세요.' });
    }

    const [customer] = await db.query(
        "SELECT CASE WHEN EXISTS (SELECT 1 FROM customer WHERE email = ? AND password = ?) THEN true ELSE false END AS result",
        [id, password]
    );

    const [admin] = await db.query("SELECT CASE WHEN EXISTS (SELECT 1 FROM customer WHERE email = ? AND password = ? AND admin_yn = 'Y') THEN true ELSE false END AS result",[id, password]);

    if (customer[0].result !== 1) {
        return res.status(401).json(rows);
    }
    const [userInfo] = await db.query(
        "SELECT uid,email,user_name as userName,tel_no as telNo, us.status_id as statusId,us.status_name as statusName,us.status_code as statusCode,ug.grade_id AS gradeId,ug.grade_name as gradeName,ug.grade_code as gradeCode,blacklist_yn as backlistYn,referral_path as referralPath,profile_image as profileImage, search_history_yn as searchHistoryYn, DATE_FORMAT(joined_at, '%Y-%m-%d') as joinedAt, DATE_FORMAT(last_login_at, '%Y-%m-%d') as lastLoginAt, DATE_FORMAT(password_changed_at, '%Y-%m-%d') as passwordChangedDt,DATE_FORMAT(withdrawn_at, '%Y-%m-%d') as withdrawnAt  " +
        "FROM customer cst " +
        "inner join user_status us on cst.status_id = us.status_id " +
        "inner join user_grade ug on cst.grade_id = ug.grade_id " +
        "WHERE email = ?",[id]);

    const [userCart] = await db.query(
        "SELECT cart_id as cartId, uid, p.p_id as pId, o_id as oId, quantity, selected_yn as selectedYn, created_at as createdAt, updated_at as updatedAt, p.p_name as pName, p_name as pName, category_id as categoryId, manufacturer, rocket_growth_yn as rocketGrowthYn, brand_name as brandName, p_original_price as pOriginalPrice, (select discount_price from product_discount pd where pd.p_id = p.p_id and pd.discount_type ='SALE') as salePrice, (select discount_price from product_discount pd where pd.p_id = p.p_id and pd.discount_type ='SPECIAL') as specialPrice, p_price as pPrice, concat(pi.img_path,pi.img_server_name) as pImage "+
        "FROM product_cart pc "+
        "inner join products p on pc.p_id = p.p_id "+
        "inner join product_images pi on p.p_id = pi.p_id and pi.image_type = 'THUMB' "+
        "WHERE uid = ?",[userInfo[0].uid]
    )

    await db.query('UPDATE customer SET joined_at = NOW() WHERE email = ?', [id]);
    let trfa = false;
    if(admin[0].result === 1){
        trfa = true;
    }

    req.session.user = {id,loggedIn: true,adminYn: trfa,userInfo:userInfo[0],userCart:userCart};
    req.session.save((err) => {
        if (err) return next(err);
        res.json(customer);
    });
};

exports.adminSession = async (req, res, next) => {
    if (req.session.user.adminYn && req.session.user.loggedIn) {
        return res.json({ isLoggedIn: true, user: req.session.user });
    }
    res.status(401).json({ isLoggedIn: false, user: null });
}