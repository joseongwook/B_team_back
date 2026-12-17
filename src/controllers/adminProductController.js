const db = require('../config/db');


exports.getProductList = async (req, res) => {

    const [productCount] = await db.query("select count(*) as count from products");
    const [normalCount] = await db.query("select count(*) as count from products where p_view_yn = 'Y' and p_status = '2'");
    const [hiddenCount] = await db.query("select count(*) as count from products where p_view_yn = 'N' or p_status = '3'");
    const [lowStock] = await db.query("select p.p_id,p.p_name,sum(po.stock_qty) as stockQty,p.low_stock_threshold  from products p inner join product_option po on p.p_id = po.p_id group by po.p_id having sum(po.stock_qty) < 10 and sum(po.stock_qty) > 0");

    const [initListData] = await db.query("select concat(t.img_path,t.img_server_name ) as image,c.category_name as category_name,(select c.category_name from category c2 where c.category_high_id  = c2.category_id) as height_category_name,(select sum(stock_qty) from product_option po where po.p_id = p.p_id group by p_id) qty,p.p_status,COALESCE((SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND pd.end_at > NOW() AND pd.discount_type IN ('SPECIAL', 'SALE') ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 WHEN 'SALE' THEN 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1),p.p_price) AS price from products p inner join product_images t on t.p_id = p.p_id and t.image_type = 'THUMB' inner join category c on p.category_id = c.category_id");
    const data = {
        productCount: productCount,
        normalCount: normalCount,
        hiddenCount: hiddenCount,
        lowStock: lowStock,
        initListData: initListData
    }
    res.json(data);
}
