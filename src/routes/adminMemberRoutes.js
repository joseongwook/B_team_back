const express = require('express');
const router = express.Router();
const adminMemberController = require('../controllers/adminMemberController');
const { authenticateToken, requireAdmin } = require('../middleware/authenticateToken');

router.use(authenticateToken, requireAdmin);
router.get('/getData', adminMemberController.getMember);
router.get('/searchList', adminMemberController.getMemberList);
router.get('/export', adminMemberController.exportMembers);
router.get('/detail/:m_id', adminMemberController.getMemberDetail);
router.delete('/deleteData', adminMemberController.deleteMembers);
router.put('/bulkStatusUpdate', adminMemberController.updateMemberStatuses);

module.exports = router;