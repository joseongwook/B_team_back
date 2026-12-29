const db = require('../config/db');
const SERVER_ORIGIN = require('../config/serverOrigin');

const getCart = async (req, res) => {
    try {
        const [rows] = await db.query(
            "SELECT pc.cart_id AS id, pc.p_id AS productId, pc.o_id AS optionId, pc.quantity, pc.selected_yn, p.p_name AS name, p.shipping_type_id AS deliveryType, p.p_original_price, p.p_price, po.price_delta, po.unit_quantity, po.o_name AS optionName, po.stock_qty AS stock, (p.del_yn = 'N' AND p.p_view_yn = 'Y' AND p.p_status = 2 AND po.active_yn = 'Y') AS onSale, (SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND (pd.end_at IS NULL OR pd.end_at >= NOW()) ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 ELSE 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1) AS discount_price, (SELECT CONCAT(pi.img_path, pi.img_server_name) FROM product_images pi WHERE pi.p_id = p.p_id AND pi.image_type = 'THUMB' ORDER BY pi.sort_order, pi.img_id LIMIT 1) AS image FROM product_cart pc INNER JOIN products p ON p.p_id = pc.p_id LEFT JOIN product_option po ON po.o_id = pc.o_id AND po.p_id = pc.p_id WHERE pc.uid = ? ORDER BY pc.created_at DESC, pc.cart_id DESC",
            [req.auth.uid]
        );
        return res.json(rows.map(row => {
            const delta = Number(row.price_delta) || 0;
            const price = Number(row.discount_price ?? row.p_price) + delta;
            const originalPrice = Math.max(Number(row.p_original_price) + delta, price);
            const image = row.image && new URL(row.image, SERVER_ORIGIN).href;
            return {
                id: row.id, productId: row.productId, optionId: row.optionId,
                name: row.name, optionName: row.optionName, image: image || '',
                stock: Number(row.stock || 0), available: Boolean(Number(row.onSale)) && Number(row.stock) > 0,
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
    const q = Number(req.body?.q ?? 1);
    const requestedOption = req.body?.optionId == null ? null : Number(req.body.optionId);
    if (!Number.isSafeInteger(q) || q < 1) {
        return res.status(400).json({ message: '수량은 1 이상의 정수여야 합니다.' });
    }
    if (requestedOption !== null && (!Number.isSafeInteger(requestedOption) || requestedOption < 1)) {
        return res.status(400).json({ message: '올바른 옵션 번호가 필요합니다.' });
    }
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
            "SELECT po.o_id, po.stock_qty FROM product_option po INNER JOIN products p ON p.p_id = po.p_id WHERE p.p_id = ? AND p.del_yn = 'N' AND p.p_view_yn = 'Y' AND p.p_status = 2 AND po.active_yn = 'Y' AND (? IS NULL OR po.o_id = ?) ORDER BY (po.is_default = 'Y') DESC, po.sort_order, po.o_id LIMIT 1 FOR UPDATE",
            [productId, requestedOption, requestedOption]
        );
        if (!options.length || options[0].stock_qty < 1) {
            await connection.rollback();
            return res.status(409).json({ message: '현재 담을 수 없는 상품입니다. 상품 상세에서 옵션과 재고를 확인해 주세요.' });
        }
        const optionId = options[0].o_id;
        const [existing] = await connection.query('SELECT cart_id, quantity FROM product_cart WHERE uid = ? AND p_id = ? AND o_id = ? LIMIT 1 FOR UPDATE', [req.auth.uid, productId, optionId]);
        const quantity = Number(existing[0]?.quantity ?? 0) + q;
        if (quantity > Number(options[0].stock_qty)) {
            await connection.rollback();
            return res.status(409).json({ message: "재고 수량을 초과하여 담을 수 없습니다." });
        }
        if (existing.length) {
            await connection.query('UPDATE product_cart SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE cart_id = ? AND uid = ?', [quantity, existing[0].cart_id, req.auth.uid]);
        } else {
            await connection.query("INSERT INTO product_cart (uid, p_id, o_id, quantity, selected_yn, updated_at) VALUES (?, ?, ?, ?, 'Y', CURRENT_TIMESTAMP)", [req.auth.uid, productId, optionId, q]);
        }
        await connection.commit();
        return res.status(existing.length ? 200 : 201).json({
            added: true, quantity, message: `장바구니에 상품 ${q}개를 담았습니다.`
        });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('장바구니 담기 실패:', error);
        return res.status(500).json({ message: '장바구니에 담지 못했습니다. 다시 시도해 주세요.' });
    } finally {
        if (connection) connection.release();
    }
};

module.exports.deleteItem = async (req, res) => {
    const cartId = Number(req.params.cartId);
    if (!Number.isSafeInteger(cartId) || cartId < 1) {
        return res.status(400).json({ message: '올바른 장바구니 항목 번호가 필요합니다.' });
    }
    try {
        await db.query('DELETE FROM product_cart WHERE cart_id = ? AND uid = ?', [cartId, req.auth.uid]);
        return res.status(204).end();
    } catch (error) {
        console.error('장바구니 상품 삭제 실패:', error);
        return res.status(500).json({ message: '장바구니에서 상품을 삭제하지 못했습니다.' });
    }
};

module.exports.updateQuantity = async (req, res) => {
    const cartId = Number(req.params.cartId);
    const quantity = req.body?.quantity;
    if (![cartId, quantity].every(value => Number.isSafeInteger(value) && value > 0)) {
        return res.status(400).json({ message: '장바구니 번호와 수량을 확인해 주세요.' });
    }
    const [result] = await db.query(
        `UPDATE product_cart pc JOIN products p ON p.p_id = pc.p_id
         JOIN product_option po ON po.p_id = pc.p_id AND po.o_id = pc.o_id
         SET pc.quantity = ?, pc.updated_at = CURRENT_TIMESTAMP
         WHERE pc.cart_id = ? AND pc.uid = ? AND p.del_yn = 'N' AND p.p_view_yn = 'Y'
           AND p.p_status = 2 AND po.active_yn = 'Y' AND po.stock_qty >= ?`,
        [quantity, cartId, req.auth.uid, quantity]
    );
    if (!result.affectedRows) return res.status(409).json({ message: '재고나 판매 상태가 변경되었습니다. 장바구니를 새로고침해 주세요.' });
    res.json({ quantity });
};
