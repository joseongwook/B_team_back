const db = require('../config/db');

// 패밀리 - 기저귀 상품 목록 조회
exports.getFamily = async (req, res) => {
  try {
    const sql = `
      SELECT
        p.p_id AS id,
        p.p_name AS name,
        p.brand_name AS brand,
        p.p_price AS price,
        p.p_original_price AS original_price,

        CASE
          WHEN p.shipping_type_id = 1 THEN 1
          ELSE 0
        END AS rocket_delivery,

        CASE
          WHEN p.p_original_price > p.p_price
            AND p.p_original_price > 0
          THEN ROUND(
            (1 - p.p_price / p.p_original_price) * 100
          )
          ELSE 0
        END AS discount_rate,

        i.img_server_name AS image,
        rv.rating AS rating,
        COALESCE(rv.review_count, 0) AS review_count,
        p.create_date AS create_date,
        COALESCE(s.sales_count, 0) AS sales_count

      FROM products AS p

      LEFT JOIN product_images AS i
        ON p.p_id = i.p_id
        AND i.image_type = 'THUMB'

      LEFT JOIN (
        SELECT
          o.p_id,
          ROUND(AVG(r.rating), 1) AS rating,
          COUNT(r.review_id) AS review_count
        FROM order_item AS o
        JOIN review AS r
          ON o.order_item_id = r.order_item_id
        WHERE r.visible_yn = 'Y'
        GROUP BY o.p_id
      ) AS rv
        ON p.p_id = rv.p_id

      LEFT JOIN (
        SELECT
          p_id,
          SUM(quantity) AS sales_count
        FROM order_item
        WHERE item_status IN (
          'COMPLETED',
          'DELIVERED',
          'SHIPPING',
          'ORDERED'
        )
        GROUP BY p_id
      ) AS s
        ON p.p_id = s.p_id

      WHERE p.category_id = 18
        AND p.p_code LIKE 'FAMILY-DIAPER%'

      ORDER BY p.p_id ASC
    `;

    // SQL 실행
    const [rows] = await db.query(sql);

    // 조회 결과 반환
    res.json(rows);

  } catch (err) {
    console.error('패밀리 상품 조회 실패:', err);

    res.status(500).json({
      error: '상품 조회 실패'
    });
  }
};


// 상품 상세 정보 조회
exports.getProductDetail = async (req, res) => {

  // URL에서 상품 ID 가져오기
  const { id } = req.params;

  try {
    const sql = `
      SELECT
        p.p_id AS id,
        p.p_name AS name,
        p.brand_name AS brand,
        p.manufacturer,
        p.p_price AS price,
        p.p_original_price AS original_price,
        p.p_desc AS description,

        CASE
          WHEN p.p_original_price > p.p_price
            AND p.p_original_price > 0
          THEN ROUND(
            (1 - p.p_price / p.p_original_price) * 100
          )
          ELSE 0
        END AS discount_rate,

        CASE
          WHEN s.shipping_code = 'ROCKET' THEN 1
          ELSE 0
        END AS rocket_delivery,

        s.shipping_name

      FROM products AS p

      LEFT JOIN shipping_type AS s
        ON p.shipping_type_id = s.shipping_type_id

      WHERE p.p_id = ?
    `;

    // 상품 정보 조회
    const [rows] = await db.query(sql, [id]);

    // 해당 상품이 없는 경우
    if (rows.length === 0) {
      return res.status(404).json({
        error: '상품을 찾을 수 없습니다.'
      });
    }

    // 상품 이미지 조회
    const imageSql = `
      SELECT
        img_id,
        img_server_name,
        img_path,
        image_type,
        sort_order
      FROM product_images
      WHERE p_id = ?
      ORDER BY FIELD(
        image_type,
        'THUMB',
        'MAIN',
        'SUB',
        'DETAIL'
      ), sort_order ASC
    `;

    // 이미지 SQL 실행
    const [images] = await db.query(imageSql, [id]);

    // 상품 정보와 이미지 정보 함께 반환
    res.json({
      ...rows[0],
      images: images
    });

  } catch (err) {
    console.error('상품 상세 조회 실패:', err);

    res.status(500).json({
      error: '상품 상세 조회 실패'
    });
  }
};