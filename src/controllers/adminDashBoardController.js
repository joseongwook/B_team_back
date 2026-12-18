const db = require('../config/db');

exports.getDashBoard = async (req, res) => {
    const [outOfStock] = await db.query("select p.p_id,p.p_name,sum(po.stock_qty) as stock_qty from products p inner join product_option po on p.p_id = po.p_id group by po.p_id having sum(po.stock_qty) = 0");
    const [lowStock] = await db.query("select p.p_id,p.p_name,sum(po.stock_qty) as stockQty,p.low_stock_threshold  from products p inner join product_option po on p.p_id = po.p_id group by po.p_id having sum(po.stock_qty) < 10 and sum(po.stock_qty) > 0");
    const [productCount] = await db.query("select count(*) as count from products");
    const [orderCount] = await db.query("select p_status,count(*) as count from products group by p_status");
    const [hiddenCount] = await db.query("select count(*) as count from products where p_view_yn = 'N'");

    const data = {
        outOfStock : outOfStock,
        lowStock: lowStock,
        productCount: productCount,
        orderCount : orderCount,
        hiddenCount : hiddenCount
    };

    res.json(data);
}