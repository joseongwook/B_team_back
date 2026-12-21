const express = require('express');
const router = express.Router();
const productRoutes = require('../controllers/productController');


// 패밀리 상품 목록 조회
router.get('/family', productRoutes.getFamily);
router.get('/family/categories', productRoutes.getFamilyCategories);
router.get('/family/filters', productRoutes.getFamilyFilters);

// 상품 상세 정보 조회
router.get('/detail/:id', productRoutes.getProductDetail);

module.exports = router;