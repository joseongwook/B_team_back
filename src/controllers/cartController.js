const db = require('../config/db');

const getCart = async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT pc.cart_id AS id, pc.p_id AS productId, pc.o_id AS optionId, pc.quantity, pc.selected_yn, p.p_name AS name, p.shipping_type_id AS deliveryType, p.p_original_price, p.p_price, po.price_delta, po.unit_quantity, po.o_name AS optionName, (SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND (pd.end_at IS NULL OR pd.end_at >= NOW()) ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 ELSE 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1) AS discount_price, (SELECT CONCAT(pi.img_path, pi.img_server_name) FROM product_images pi WHERE pi.p_id = p.p_id AND pi.image_type = 'THUMB' ORDER BY pi.sort_order, pi.img_id LIMIT 1) AS image FROM product_cart pc INNER JOIN products p ON p.p_id = pc.p_id LEFT JOIN product_option po ON po.o_id = pc.o_id AND po.p_id = pc.p_id WHERE pc.uid = ? ORDER BY pc.created_at DESC, pc.cart_id DESC",
            [req.auth.uid]
        );
        return res.json(rows.map(row => {
            const delta = Number(row.price_delta) || 0;
            const price = Number(row.discount_price ?? row.p_price) + delta;
            const originalPrice = Math.max(Number(row.p_original_price) + delta, price);
            const image = row.image && (/^https?:\/\//i.test(row.image) ? row.image : 'http://localhost:5000' + row.image);
            return {
                id: row.id, productId: row.productId, optionId: row.optionId,
                name: row.name, optionName: row.optionName, image: image || '',
                quantity: Number(row.quantity), checked: row.selected_yn === 'Y',
                deliveryType: [1, 2, 3, 4].includes(Number(row.deliveryType)) ? Number(row.deliveryType) : 4,
                price, originalPrice,
                discount: originalPrice > 0 ? Math.round((1 - price / originalPrice) * 100) : 0,
                unitPrice: '',
            };
        }));
    } catch (error) {
        console.error('Cart query failed:', error);
        return res.status(500).json({ message: "장바구니 목록을 불러오지 못했습니다." });
    }
};

module.exports = { getCart };


module.exports.addItem = async (req, res) => {
    const productId = Number(req.body?.productId);
    const q = Number(req.body?.q||1);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ message: '올바른 상품 번호가 필요합니다.' });
    }
    let connection;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        const [customers] = await connection.query('SELECT uid FROM customer WHERE uid = ? FOR UPDATE', [req.auth.uid]);
        if (!customers.length) {
            await connection.rollback();
            return res.status(401).json({ message: '로그인이 필요합니다.' });
        }
        const [options] = await connection.query(
            "SELECT po.o_id, po.stock_qty FROM product_option po INNER JOIN products p ON p.p_id = po.p_id WHERE p.p_id = ? AND p.del_yn = 'N' AND p.p_view_yn = 'Y' AND po.active_yn = 'Y' ORDER BY (po.is_default = 'Y') DESC, po.sort_order, po.o_id LIMIT 1 FOR UPDATE",
            [productId]
        );
        if (!options.length || options[0].stock_qty < 1) {
            await connection.rollback();
            return res.status(409).json({ message: '현재 담을 수 없는 상품입니다. 상품 상세에서 옵션과 재고를 확인해 주세요.' });
        }
        const optionId = options[0].o_id;
        const [existing] = await connection.query('SELECT cart_id, quantity FROM product_cart WHERE uid = ? AND p_id = ? AND o_id = ? LIMIT 1 FOR UPDATE', [req.auth.uid, productId, optionId]);
        if (existing.length) {
            const quantity = Number(existing[0].quantity) + 1;
            if (quantity > Number(options[0].stock_qty)) {
                await connection.rollback();
                return res.status(409).json({ message: "재고 수량을 초과하여 담을 수 없습니다." });
            }
            await connection.query(`UPDATE product_cart SET quantity = quantity +${q}, updated_at = CURRENT_TIMESTAMP WHERE cart_id = ? AND uid = ?`, [existing[0].cart_id, req.auth.uid]);
            await connection.commit();
            return res.json({ added: true, quantity, message: "장바구니 상품 수량을 q개 늘렸습니다." });
        }
        await connection.query(`INSERT INTO product_cart (uid, p_id, o_id, quantity, selected_yn, updated_at) VALUES (?, ?, ?, ${q}, 'Y', CURRENT_TIMESTAMP)`, [req.auth.uid, productId, optionId]);
        await connection.commit();
        return res.status(201).json({ added: true, message: '장바구니에 상품 q개를 담았습니다.' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('장바구니 담기 실패:', error);
        return res.status(500).json({ message: '장바구니에 담지 못했습니다. 다시 시도해 주세요.' });
    } finally {
        if (connection) connection.release();
    }
};
