const db = require('../config/db');
const { lowStockSql, outOfStockSql } = require('./adminStock');

exports.getDashBoard = async (req, res) => {
    const [outOfStock] = await db.query(outOfStockSql);
    const [lowStock] = await db.query(lowStockSql);
    const [productCount] = await db.query("SELECT COUNT(*) AS count FROM products WHERE del_yn = 'N'");
    const [productStatusCounts] = await db.query(
        "SELECT p_status, COUNT(*) AS count FROM products WHERE del_yn = 'N' GROUP BY p_status"
    );
    const [hiddenCount] = await db.query(
        "SELECT COUNT(*) AS count FROM products WHERE del_yn = 'N' AND p_view_yn = 'N'"
    );

    res.json({
        outOfStock,
        lowStock,
        productCount,
        productStatusCounts,
        orderCount: productStatusCounts, // 기존 관리자 화면 호환
        hiddenCount,
    });
};
