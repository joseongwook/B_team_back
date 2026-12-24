const db = require('../config/db');

const price = `COALESCE((
  SELECT discount_price FROM product_discount d
  WHERE d.p_id = p.p_id AND active_yn = 'Y' AND start_at <= NOW()
    AND (end_at IS NULL OR end_at > NOW())
  ORDER BY (discount_type = 'SPECIAL') DESC, start_at DESC, discount_id DESC LIMIT 1
), p.p_price)`;

const thumbnail = `(SELECT CONCAT(img_path, img_server_name) FROM product_images i
  WHERE i.p_id = p.p_id AND image_type = 'THUMB' ORDER BY sort_order, img_id LIMIT 1)`;

const card = `p.p_id AS id, p.p_name AS name, p.brand_name AS brand,p.category_id as categoryId,p.p_id AS pId,
  p.p_original_price AS originalPrice, ${price} AS price, ${thumbnail} AS image,
  p.shipping_type_id AS shippingType, p.unit_quantity, p.unit_name, p.unit_base_quantity`;
const available = "p.del_yn = 'N' AND p.p_view_yn = 'Y' AND p.p_status = 2";
const purchased = "oi.item_status IN ('ORDERED', 'SHIPPING', 'DELIVERED', 'COMPLETED')";

async function query(sql, ...params) {
  const [rows] = await db.query(sql, params);
  return rows;
}

exports.getMyPage = async (req, res) => {
  const { uid } = req.auth;
  const page = Number(req.query.page);
  const section = req.query.section;
  const offset = Number.isSafeInteger(page) && page > 0 && page <= 100000 ? (page - 1) * 12 : 0;
  const limit = (name, preview) => section === name ? '13 OFFSET ' + offset : String(preview);
  const [orders, frequent, recommendations] = await Promise.all([
    query(`SELECT p.p_id as pId,p.category_id as categoryId,oi.order_item_id AS id, oi.product_name AS name, oi.quantity,
             oi.item_status AS status, oi.shipping_type_id AS shippingType,
             DATE_FORMAT(o.created_at, '%Y.%m.%d') AS date,
             oi.unit_price * oi.quantity - COALESCE(oi.discount_amount, 0) AS price,
             COALESCE(${thumbnail}, oi.thumbnail_url) AS image
           FROM product_order o JOIN order_item oi USING (order_id)
           LEFT JOIN products p ON p.p_id = oi.p_id
           WHERE o.uid = ? ORDER BY o.created_at DESC, oi.order_item_id DESC LIMIT ${limit('orders', 4)}`, uid),
    query(`SELECT ${card}, history.times AS count
           FROM (SELECT oi.p_id, COUNT(DISTINCT o.order_id) AS times, MAX(o.created_at) AS latest
                 FROM product_order o JOIN order_item oi USING (order_id)
                 WHERE o.uid = ? AND ${purchased} GROUP BY oi.p_id) history
           JOIN products p ON p.p_id = history.p_id
           WHERE ${available} ORDER BY history.times DESC, history.latest DESC, p.p_id LIMIT ${limit('frequent', 3)}`, uid),
    query(`WITH history AS (
             SELECT oi.p_id, pr.category_id FROM product_order o
             JOIN order_item oi USING (order_id) JOIN products pr ON pr.p_id = oi.p_id
             WHERE o.uid = ? AND ${purchased}
           ), ratings AS (
             SELECT oi.p_id, ROUND(AVG(r.rating), 1) AS rating, COUNT(*) AS reviews
             FROM review r JOIN order_item oi USING (order_item_id)
             WHERE r.visible_yn = 'Y' GROUP BY oi.p_id
           )
           SELECT ${card}, COALESCE(r.rating, 0) AS rating, COALESCE(r.reviews, 0) AS reviews
           FROM products p LEFT JOIN ratings r ON r.p_id = p.p_id
           LEFT JOIN (SELECT category_id, COUNT(*) AS times FROM history GROUP BY category_id) h
             ON h.category_id = p.category_id
           WHERE ${available} AND NOT EXISTS (SELECT 1 FROM history WHERE p_id = p.p_id)
           ORDER BY h.times DESC, r.rating DESC, r.reviews DESC, p.p_id LIMIT ${limit('recommendations', 3)}`, uid),
  ]);
  res.json({ orders, frequent, recommendations });
};

exports.getProductDetail = async (req, res) => {
  const { id } = req.params;
  // 기존 상품 번호 없는 링크는 해당 분류에서 판매 중인 첫 상품을 조회한다.
  const category = id === 'food' ? 31 : id === 'baby' ? 72 : null;
  if (!category && !/^[1-9]\d*$/.test(id)) {
    return res.status(400).json({ message: '올바른 상품 번호가 필요합니다.' });
  }
  const [product] = await query(`
    SELECT ${card}, p.p_status AS saleStatus, p.category_id, p.manufacturer, p.p_desc AS description,
           p.seller_name, p.delivery_guide, p.return_policy, s.shipping_name, s.shipping_code
    FROM products p JOIN category c ON c.category_id = p.category_id
    LEFT JOIN shipping_type s ON s.shipping_type_id = p.shipping_type_id
    WHERE p.del_yn = 'N' AND p.p_view_yn = 'Y'
      AND ${category ? 'c.category_high_id = ? AND p.p_status = 2' : 'p.p_id = ?'}
    ORDER BY p.p_id LIMIT 1`, category || id);
  if (!product) return res.status(404).json({ message: '상품을 찾을 수 없습니다.' });

  const pid = product.id;
  const [images, info, options, reviews, recommendations] = await Promise.all([
    query(`SELECT img_id, img_server_name, img_path, image_type, sort_order
           FROM product_images WHERE p_id = ?
           ORDER BY FIELD(image_type, 'THUMB', 'MAIN', 'SUB', 'DETAIL'), sort_order, img_id`, pid),
    query(`SELECT pi_name AS label, pi_desc AS value FROM product_info
           WHERE p_id = ? ORDER BY sort_order, pi_id`, pid),
    query(`SELECT o_id AS id, o_name AS name, price_delta AS delta, stock_qty AS stock
           FROM product_option WHERE p_id = ? AND active_yn = 'Y'
           ORDER BY (is_default = 'Y') DESC, sort_order, o_id`, pid),
    query(`SELECT r.review_id AS id, r.rating, r.content AS text,
             GROUP_CONCAT(DISTINCT k.keyword_name ORDER BY k.keyword_name SEPARATOR '|') AS keywords
           FROM order_item oi JOIN review r USING (order_item_id)
           LEFT JOIN review_keyword_map m ON m.review_id = r.review_id
           LEFT JOIN review_keyword k ON k.keyword_id = m.keyword_id
           WHERE oi.p_id = ? AND r.visible_yn = 'Y'
           GROUP BY r.review_id, r.rating, r.content, r.created_at
           ORDER BY r.created_at DESC, r.review_id DESC`, pid),
    query(`SELECT ${card} FROM products p
           WHERE p.category_id = ? AND p.p_id <> ? AND ${available}
           ORDER BY EXISTS (SELECT 1 FROM product_option_link l WHERE l.p_id = ?
             AND l.linked_p_id = p.p_id AND l.active_yn = 'Y') DESC, p.p_id LIMIT 3`,
          product.category_id, pid, pid),
  ]);
  res.json({...product, images, info, options, reviews, recommendations,original_price: product.originalPrice,discount_rate: product.originalPrice > 0? Math.max(0, Math.round(100 * (1 - product.price / product.originalPrice))) : 0,rocket_delivery: Number(product.shipping_code === 'ROCKET'),});
};
