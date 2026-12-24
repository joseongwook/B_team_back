const stockFrom = `
    FROM products p
    LEFT JOIN product_option po ON po.p_id = p.p_id AND po.active_yn = 'Y'
    WHERE p.del_yn = 'N'
    GROUP BY p.p_id, p.p_name, p.low_stock_threshold`;

exports.lowStockSql = `
    SELECT p.p_id, p.p_name, SUM(po.stock_qty) AS stockQty, p.low_stock_threshold
    ${stockFrom}
    HAVING stockQty > 0 AND stockQty < COALESCE(p.low_stock_threshold, 10)`;

exports.outOfStockSql = `
    SELECT p.p_id, p.p_name, COALESCE(SUM(po.stock_qty), 0) AS stock_qty
    ${stockFrom}
    HAVING COALESCE(SUM(po.stock_qty), 0) = 0`;
