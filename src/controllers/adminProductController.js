const db = require('../config/db');


exports.getProduct = async (req, res) => {

    const [productCount] = await db.query("select count(*) as count from products where del_yn = 'N'");
    const [normalCount] = await db.query("select count(*) as count from products where p_view_yn = 'Y' and p_status = '2' and del_yn = 'N'");
    const [hiddenCount] = await db.query("select count(*) as count from products where p_view_yn = 'N' or p_status = '3' and del_yn = 'N'");
    const [lowStock] = await db.query("select p.p_id,p.p_name,sum(po.stock_qty) as stockQty,p.low_stock_threshold  from products p inner join product_option po on p.p_id = po.p_id where del_yn = 'N' group by po.p_id having sum(po.stock_qty) < 10 and sum(po.stock_qty) > 0");

    const [initListData] = await db.query("select concat(t.img_path,t.img_server_name ) as image,p.p_id,p.p_name,p.brand_name,c.category_name as category_name,(select c.category_name from category c2 where c.category_high_id  = c2.category_id) as high_category_name,(select sum(stock_qty) from product_option po where po.p_id = p.p_id group by p_id) qty,(select ps_name from product_status ps where p.p_status = ps.ps_id) as status,COALESCE((SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND pd.end_at > NOW() AND pd.discount_type IN ('SPECIAL', 'SALE') ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 WHEN 'SALE' THEN 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1),p.p_price) AS price from products p inner join product_images t on t.p_id = p.p_id and t.image_type = 'THUMB' inner join category c on p.category_id = c.category_id where del_yn = 'N' order by p.p_id DESC limit 1,5");

    const data = {
        productCount: productCount,
        normalCount: normalCount,
        hiddenCount: hiddenCount,
        lowStock: lowStock,
        listData: initListData,
        pagination: {
            totalCount: initListData.totalCount,
            page: 1,
            limit: 5,
            totalPage: Math.ceil(initListData.totalCount / 5),
        }
    }
    res.json(data);
}

exports.getProductList = async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 5;
    const offset = (page - 1) * limit;
    const conditions = ["p.del_yn = 'N'"];
    const params = [];
    const priceExpression = "COALESCE((SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND pd.end_at > NOW() AND pd.discount_type IN ('SPECIAL', 'SALE') ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 WHEN 'SALE' THEN 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1), p.p_price)";

    if (req.query.category) {
        conditions.push("c.category_id = ?");
        params.push(req.query.category);
    }

    if (typeof req.query.search_text === 'string' && req.query.search_text.trim()) {
        const keyword = `%${req.query.search_text.trim()}%`;
        conditions.push("(p.p_name LIKE ? OR p.brand_name LIKE ? OR c.category_name LIKE ? OR p.p_code LIKE ?)");
        params.push(keyword, keyword, keyword, keyword);
    }

    const statuses = (Array.isArray(req.query.status) ? req.query.status : [req.query.status])
        .filter((status) => status !== undefined && status !== null)
        .flatMap((status) => String(status).split(','))
        .map((status) => status.trim())
        .filter(Boolean);

    if (statuses.length > 0) {
        conditions.push(`p.p_status IN (${statuses.map(() => '?').join(', ')})`);
        params.push(...statuses);
    }

    if (req.query.price_min !== undefined && req.query.price_min !== '') {
        conditions.push(`${priceExpression} >= ?`);
        params.push(req.query.price_min);
    }

    if (req.query.price_max !== undefined && req.query.price_max !== '') {
        conditions.push(`${priceExpression} <= ?`);
        params.push(req.query.price_max);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const fromClause = "FROM products p INNER JOIN product_images t ON t.p_id = p.p_id AND t.image_type = 'THUMB' INNER JOIN category c ON p.category_id = c.category_id";
    const [ListData] = await db.query(
        `SELECT concat(t.img_path, t.img_server_name) AS image, p.p_id, p.p_name, p.brand_name, c.category_name AS category_name, (SELECT c.category_name FROM category c2 WHERE c.category_high_id = c2.category_id) AS high_category_name, (SELECT SUM(stock_qty) FROM product_option po WHERE po.p_id = p.p_id GROUP BY p_id) qty, (SELECT ps_name FROM product_status ps WHERE p.p_status = ps.ps_id) AS status, ${priceExpression} AS price ${fromClause} ${whereClause} ORDER BY p.p_id DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
    );

    const [countRows] = await db.query(
        `SELECT COUNT(DISTINCT p.p_id) AS count ${fromClause} ${whereClause}`,
        params
    );
    const totalCount = countRows[0].count;
    const data = {
        productCount: totalCount,
        ListData: ListData,
        pagination: {
            totalCount,
            page,
            limit,
            totalPage: Math.ceil(totalCount / limit),
        }
    }
    res.json(data);
}
exports.deleteProduct = async (req, res) => {
    const productId = req.body && req.body.p_id;
    console.log(req.body);
    console.log(req.data);
    console.log(productId);

    if (productId === undefined || productId === null || productId === '') {
        return res.status(400).json({ message: 'p_id is required' });
    }

    try {
        const [result] = await db.query("update products set del_yn = 'Y', p_view_yn = 'N' where p_id = ?",[productId]);
        console.log(result);
        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Product not found' });
        }

        return res.json({
            message: 'Product deleted',
            p_id: productId,
            affectedRows: result.affectedRows,
        });
    } catch (error) {
        console.error(`상품 삭제 실패 (상품번호: ${productId})`, error);
        return res.status(500).json({ message: 'Failed to delete product' });
    }
}