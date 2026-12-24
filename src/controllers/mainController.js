const db = require('../config/db');

const SERVER_ORIGIN = process.env.SERVER_ORIGIN || 'http://localhost:5000';

// 메인 Contents01: 재구매 주기/횟수 기반 상품 조회 (카테고리 필터 지원)
exports.getReorderItems = async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit || 10), 1), 30);
  const userId = Number(req.query.userId || 0);
  const categoryId = Number(req.query.categoryId || 0);

  try {
    const sql = `
      WITH RECURSIVE category_tree AS (
        SELECT c.category_id, c.category_high_id
        FROM category c
        WHERE (? = 0 OR c.category_id = ?)
          AND c.active_yn = 'Y'
        UNION ALL
        SELECT c.category_id, c.category_high_id
        FROM category c
        INNER JOIN category_tree ct
          ON c.category_high_id = ct.category_id
        WHERE c.active_yn = 'Y'
      ),
      discount_info AS (
        SELECT
          pd.p_id,
          pd.discount_price,
          ROW_NUMBER() OVER (
            PARTITION BY pd.p_id
            ORDER BY
              CASE pd.discount_type WHEN 'SPECIAL' THEN 1 ELSE 2 END,
              pd.start_at DESC,
              pd.discount_id DESC
          ) AS rn
        FROM product_discount pd
        WHERE pd.active_yn = 'Y'
          AND pd.start_at <= NOW()
          AND pd.end_at > NOW()
      ),
      review_info AS (
        SELECT
          o.p_id,
          ROUND(AVG(r.rating), 1) AS rating,
          COUNT(r.review_id) AS review_count
        FROM order_item o
        INNER JOIN review r
          ON o.order_item_id = r.order_item_id
        WHERE r.visible_yn = 'Y'
        GROUP BY o.p_id
      ),
      buy_info AS (
        SELECT
          oi.p_id,
          COUNT(*) AS buy_count
        FROM order_item oi
        ${userId > 0 ? 'INNER JOIN orders ord ON ord.order_id = oi.order_id' : ''}
        WHERE oi.item_status IN ('COMPLETED', 'DELIVERED', 'SHIPPING', 'ORDERED')
          ${userId > 0 ? 'AND ord.user_id = ?' : ''}
        GROUP BY oi.p_id
      ),
      thumbnail_info AS (
        SELECT
          i.p_id,
          i.img_path,
          i.img_server_name,
          ROW_NUMBER() OVER (
            PARTITION BY i.p_id
            ORDER BY i.sort_order ASC, i.img_id ASC
          ) AS rn
        FROM product_images i
        WHERE i.image_type = 'THUMB'
      )
      SELECT
        p.p_id AS id,
        p.p_name AS title,
        CONCAT('/sub/productDetail/', p.p_id) AS path,
        CASE
          WHEN i.img_path IS NULL OR i.img_server_name IS NULL THEN ''
          WHEN i.img_path LIKE 'http%' THEN CONCAT(i.img_path, i.img_server_name)
          ELSE CONCAT(
            ?,
            CASE WHEN LEFT(i.img_path, 1) = '/' THEN '' ELSE '/' END,
            i.img_path,
            CASE
              WHEN RIGHT(i.img_path, 1) = '/' OR LEFT(i.img_server_name, 1) = '/' THEN ''
              ELSE '/'
            END,
            i.img_server_name
          )
        END AS image,
        p.p_name AS alt,
        COALESCE(b.buy_count, 0) AS buy_count,
        COALESCE(rv.rating, 0) AS rating,
        COALESCE(rv.review_count, 0) AS review_count,
        COALESCE(pd.discount_price, p.p_price) AS price,
        CASE WHEN p.shipping_type_id = 1 THEN 1 ELSE 0 END AS rocket_delivery
      FROM products p
      INNER JOIN category_tree ct
        ON p.category_id = ct.category_id
      LEFT JOIN buy_info b
        ON p.p_id = b.p_id
      LEFT JOIN discount_info pd
        ON p.p_id = pd.p_id
        AND pd.rn = 1
      LEFT JOIN thumbnail_info i
        ON p.p_id = i.p_id
        AND i.rn = 1
      LEFT JOIN review_info rv
        ON p.p_id = rv.p_id
      WHERE p.del_yn = 'N'
        AND p.p_view_yn = 'Y'
      ORDER BY COALESCE(b.buy_count, 0) DESC, p.p_id ASC
      LIMIT ?
    `;

    const params =
      userId > 0
        ? [categoryId, categoryId, userId, SERVER_ORIGIN, limit]
        : [categoryId, categoryId, SERVER_ORIGIN, limit];

    const [rows] = await db.query(sql, params);

    return res.json(rows);
  } catch (error) {
    console.error('메인 재구매 상품 조회 실패:', error);
    return res.status(500).json({ message: '메인 상품 목록을 불러오지 못했습니다.' });
  }
};

// 메인 Contents02: 카테고리별 할인 상품 조회 (탭 1~5 공용)
exports.getSaleItems = async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit || 12), 1), 30);
  const categoryId = Number(req.query.categoryId || 0);
  const onlyDiscount = req.query.onlyDiscount !== '0'; // 기본값: 할인 상품만

  try {
    const sql = `
      WITH RECURSIVE category_tree AS (
        SELECT c.category_id, c.category_high_id
        FROM category c
        WHERE (? = 0 OR c.category_id = ?)
          AND c.active_yn = 'Y'
        UNION ALL
        SELECT c.category_id, c.category_high_id
        FROM category c
        INNER JOIN category_tree ct
          ON c.category_high_id = ct.category_id
        WHERE c.active_yn = 'Y'
      ),
      discount_info AS (
        SELECT
          pd.p_id,
          pd.discount_price,
          ROW_NUMBER() OVER (
            PARTITION BY pd.p_id
            ORDER BY
              CASE pd.discount_type WHEN 'SPECIAL' THEN 1 ELSE 2 END,
              pd.start_at DESC,
              pd.discount_id DESC
          ) AS rn
        FROM product_discount pd
        WHERE pd.active_yn = 'Y'
          AND pd.start_at <= NOW()
          AND pd.end_at > NOW()
      ),
      review_info AS (
        SELECT
          o.p_id,
          ROUND(AVG(r.rating), 1) AS rating,
          COUNT(r.review_id) AS review_count
        FROM order_item o
        INNER JOIN review r
          ON o.order_item_id = r.order_item_id
        WHERE r.visible_yn = 'Y'
        GROUP BY o.p_id
      ),
      thumbnail_info AS (
        SELECT
          i.p_id,
          i.img_path,
          i.img_server_name,
          ROW_NUMBER() OVER (
            PARTITION BY i.p_id
            ORDER BY i.sort_order ASC, i.img_id ASC
          ) AS rn
        FROM product_images i
        WHERE i.image_type = 'THUMB'
      )
      SELECT
        p.p_id AS id,
        p.p_name AS name,
        p.category_id,
        CONCAT('/sub/productDetail/', p.p_id) AS path,
        CASE
          WHEN i.img_path IS NULL OR i.img_server_name IS NULL THEN ''
          WHEN i.img_path LIKE 'http%' THEN CONCAT(i.img_path, i.img_server_name)
          ELSE CONCAT(
            ?,
            CASE WHEN LEFT(i.img_path, 1) = '/' THEN '' ELSE '/' END,
            i.img_path,
            CASE
              WHEN RIGHT(i.img_path, 1) = '/' OR LEFT(i.img_server_name, 1) = '/' THEN ''
              ELSE '/'
            END,
            i.img_server_name
          )
        END AS image,
        p.p_name AS alt,
        p.p_price AS original_price,
        COALESCE(pd.discount_price, p.p_price) AS price,
        CASE
          WHEN pd.discount_price IS NOT NULL AND p.p_price > pd.discount_price
            THEN ROUND(((p.p_price - pd.discount_price) / p.p_price) * 100)
          ELSE 0
        END AS discount_rate,
        COALESCE(rv.rating, 0) AS rating,
        COALESCE(rv.review_count, 0) AS review_count,
        CASE WHEN p.shipping_type_id = 1 THEN 'ROCKET' ELSE 'NORMAL' END AS shippingType
      FROM products p
      INNER JOIN category_tree ct
        ON p.category_id = ct.category_id
      LEFT JOIN discount_info pd
        ON p.p_id = pd.p_id
        AND pd.rn = 1
      LEFT JOIN thumbnail_info i
        ON p.p_id = i.p_id
        AND i.rn = 1
      LEFT JOIN review_info rv
        ON p.p_id = rv.p_id
      WHERE p.del_yn = 'N'
        AND p.p_view_yn = 'Y'
        ${onlyDiscount ? 'AND pd.discount_price IS NOT NULL AND p.p_price > pd.discount_price' : ''}
      ORDER BY discount_rate DESC, COALESCE(rv.review_count, 0) DESC, p.p_id ASC
      LIMIT ?
    `;

    const params = [categoryId, categoryId, SERVER_ORIGIN, limit];
    const [rows] = await db.query(sql, params);

    return res.json(rows);
  } catch (error) {
    console.error('메인 할인 상품 조회 실패:', error);
    return res.status(500).json({ message: '할인 상품 목록을 불러오지 못했습니다.' });
  }
};

