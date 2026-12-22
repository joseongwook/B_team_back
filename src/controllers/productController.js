const db = require('../config/db');

const getProductCategory = async (categoryId) => {
  const [rows] = await db.query(
    `SELECT leaf.category_id
     FROM category leaf
     INNER JOIN category middle ON middle.category_id = leaf.category_high_id
     INNER JOIN category family ON family.category_id = middle.category_high_id
     WHERE leaf.category_id = ?
       AND leaf.category_depth = 3
       AND leaf.active_yn = 'Y'
       AND middle.active_yn = 'Y'
       AND family.active_yn = 'Y'
       AND family.category_name = '패밀리'
     LIMIT 1`,
    [categoryId]
  );
  return rows.length > 0;
};

exports.getProductCategories = async (req, res) => {
  const categoryId = Number(req.params.id || 0);
  if (!Number.isInteger(categoryId) || categoryId < 0) {
    return res.status(400).json({ message: '올바른 카테고리 번호가 필요합니다.' });
  }
  try {
    const [categories] = await db.query(
      `SELECT DISTINCT
         family.category_id AS family_id,
         family.category_name AS family_name,
         middle.category_id AS parent_id,
         middle.category_name AS parent_name,
         leaf.category_id AS id,
         leaf.category_name AS name,
         CASE
           WHEN leaf.category_id = selected.category_id
             THEN 1
           ELSE 0
           END AS is_selected
        FROM category selected
        INNER JOIN category family ON family.category_depth = 1 AND family.active_yn = 'Y'
        INNER JOIN category middle ON middle.category_high_id = family.category_id AND middle.category_depth = 2 AND middle.active_yn = 'Y'
        INNER JOIN category leaf ON leaf.category_high_id = middle.category_id AND leaf.category_depth = 3 AND leaf.active_yn = 'Y'
       WHERE (? = 0 OR selected.category_id = ?)
         AND selected.active_yn = 'Y'
         AND ((selected.category_depth = 1 AND family.category_id = selected.category_id) OR (selected.category_depth = 2 AND middle.category_id = selected.category_id) OR (selected.category_depth = 3 AND middle.category_id = selected.category_high_id))
       ORDER BY
         middle.sort_order,
         middle.category_id,
         leaf.sort_order,
         leaf.category_id;`, [categoryId, categoryId]);
    return res.json(categories);
  } catch (error) {
    console.error('패밀리 카테고리 조회 실패:', error);
    return res.status(500).json({ message: '카테고리 목록을 불러오지 못했습니다.' });
  }
};

exports.getProductFilters = async (req, res) => {
  const categoryId = Number(req.query.categoryId || req.params.id || 0);
  if (!Number.isInteger(categoryId) || categoryId < 0) {
    return res.status(400).json({ message: '올바른 카테고리 번호가 필요합니다.' });
  }

  try {
    const [rows] = await db.query(
      `SELECT DISTINCT f.f_id,f.f_name,f.f_type,fd.fd_id,fd.f_option
       FROM category family
        INNER JOIN category middle ON middle.category_high_id = family.category_id AND middle.category_depth = 2 AND middle.active_yn = 'Y'
        INNER JOIN category leaf ON leaf.category_high_id = middle.category_id AND leaf.category_depth = 3 AND leaf.active_yn = 'Y'
        INNER JOIN filter_info fi ON fi.category_id IN ( family.category_id, middle.category_id, leaf.category_id)
        INNER JOIN filter f ON f.f_id = fi.f_id
        LEFT JOIN filter_details fd ON fd.f_id = f.f_id
        WHERE family.category_depth = 1
            AND family.active_yn = 'Y'
            AND (? = 0 OR ? IN ( family.category_id, middle.category_id, leaf.category_id))
       ORDER BY f.f_id,fd.sort_order,fd.fd_id;`,
      [categoryId, categoryId]
    );

    const filters = new Map();
    rows.forEach((row) => {
      if (!filters.has(row.f_id)) {
        filters.set(row.f_id, {
          id: row.f_id,
          name: row.f_name,
          type: row.f_type,
          options: [],
        });
      }
      if (row.fd_id !== null) {
        filters.get(row.f_id).options.push({
          id: row.fd_id,
          label: row.f_option,
        });
      }
    });

    return res.json(Array.from(filters.values()));
  } catch (error) {
    console.error('패밀리 필터 조회 실패:', error);
    return res.status(500).json({ message: '필터를 불러오지 못했습니다.' });
  }
};

// 패밀리 상품 목록 조회. categoryId가 없거나 0이면 패밀리 전체 상품을 조회한다.
exports.getProduct = async (req, res) => {
  const { id } = req.params;
  try {
    const categoryId = Number(req.query.categoryId || 0);
    if (!Number.isInteger(categoryId) || categoryId < 0) {
      return res.status(400).json({ message: '올바른 카테고리 번호가 필요합니다.' });
    }

    const sql =
        `WITH RECURSIVE category_tree AS (
        SELECT
          c.category_id,
          c.category_name,
          c.category_depth,
          c.category_high_id
        FROM category c
        WHERE (? = 0 AND c.category_depth = 1 OR c.category_id = ?)
          AND c.active_yn = 'Y'
        UNION ALL
        SELECT
          c.category_id,
          c.category_name,
          c.category_depth,
          c.category_high_id
        FROM category c
        INNER JOIN category_tree ct
          ON c.category_high_id = ct.category_id
        WHERE c.active_yn = 'Y'),
        discount_info AS (
           SELECT
             pd.p_id,
             pd.discount_price,
             pd.discount_type,
             pd.start_at,
             pd.end_at,
             ROW_NUMBER() OVER (PARTITION BY pd.p_id ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 ELSE 2 END, pd.start_at DESC, pd.discount_id DESC) AS rn
           FROM product_discount pd
           WHERE pd.active_yn = 'Y'
             AND pd.start_at <= NOW()
             AND pd.end_at > NOW()),
         review_info AS (
           SELECT
             o.p_id,
             ROUND(AVG(r.rating), 1) AS rating,
             COUNT(r.review_id) AS review_count
           FROM order_item o
           INNER JOIN review r
            ON o.order_item_id = r.order_item_id
           WHERE r.visible_yn = 'Y'
           GROUP BY o.p_id),
         sales_info AS (
           SELECT
             p_id,
             SUM(quantity) AS sales_count
           FROM order_item
           WHERE item_status IN ( 'COMPLETED', 'DELIVERED', 'SHIPPING', 'ORDERED') GROUP BY p_id),
         thumbnail_info AS (
           SELECT
             i.p_id,
             i.img_path,
             i.img_server_name,
             ROW_NUMBER() OVER (
            PARTITION BY i.p_id
            ORDER BY i.sort_order ASC, i.img_id ASC) AS rn
               FROM product_images i
               WHERE i.image_type = 'THUMB')
      SELECT
        p.p_id AS id,
        p.category_id,
        p.p_name AS name,
        p.brand_name AS brand,
        COALESCE(pd.discount_price,p.p_price) AS price,
        p.p_original_price AS original_price,
        CASE
          WHEN p.shipping_type_id = 1 THEN 1
          ELSE 0
          END AS rocket_delivery,
        CASE
          WHEN p.p_original_price > 0
            AND p.p_original_price >
                COALESCE(pd.discount_price, p.p_price)
            THEN ROUND(
              (1 - COALESCE(pd.discount_price,p.p_price) / p.p_original_price) * 100)
          ELSE 0
          END AS discount_rate,
        CASE
          WHEN i.img_path LIKE 'http%'
            THEN CONCAT(i.img_path,i.img_server_name)
          ELSE CONCAT('http://localhost:5000',i.img_path,i.img_server_name)
          END AS image,
        COALESCE(rv.rating, 0) AS rating,
        COALESCE(rv.review_count, 0) AS review_count,
        p.create_date AS create_date,
        COALESCE(s.sales_count, 0) AS sales_count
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
         LEFT JOIN sales_info s
           ON p.p_id = s.p_id
      WHERE p.del_yn = 'N'
        AND p.p_view_yn = 'Y'
        AND (? = 0 OR p.category_id = ?)
      ORDER BY p.p_id ASC`;
    const rootId = Number(id || 0);
    if (!Number.isInteger(rootId) || rootId < 0) return res.status(400).json({ message: '올바른 카테고리 번호가 필요합니다.' });
    const [rows] = await db.query(sql, [rootId, rootId, categoryId, categoryId]);
    if (rows.length === 0) return res.json(rows);
    const productIds = rows.map((product) => product.id);
    const [productFilters] = await db.query(`SELECT pf.p_id, pf.f_id, pf.fd_id, pf.numeric_value, f.f_type,fd.f_option AS option_name FROM product_filter pf INNER JOIN filter f ON f.f_id = pf.f_id LEFT JOIN filter_details fd ON fd.fd_id = pf.fd_id WHERE pf.p_id IN (${productIds.map(() => '?').join(', ')})`, productIds);
    const filtersByProduct = new Map();
    productFilters.forEach((filter) => {
      if (!filtersByProduct.has(filter.p_id)) filtersByProduct.set(filter.p_id, []);
      filtersByProduct.get(filter.p_id).push({
        id: filter.f_id,
        type: filter.f_type,
        option_id: filter.fd_id,
        value: filter.numeric_value ?? filter.option_name,
      });
    });
    return res.json(rows.map((product) => ({
      ...product,
      filter_values: filtersByProduct.get(product.id) || [],
    })));
  } catch (error) {
    console.error('패밀리 상품 조회 실패:', error);
    return res.status(500).json({ message: '상품 목록을 불러오지 못했습니다.' });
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
