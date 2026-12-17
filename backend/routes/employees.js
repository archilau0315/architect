/**
 * D-01 数字员工目录接口（只读）
 * 挂载：/api/employees
 */
const express = require('express');
const router = express.Router();
const { requireStudioUser } = require('../services/studioAuth');
const employees = require('../services/employeeService');
const flags = require('../services/featureFlags');

function handle(res, err, fallbackCode, fallbackMessage) {
  const map = { EMPLOYEE_NOT_FOUND: [404, '数字员工不存在'] };
  if (map[err.code]) {
    return res.status(map[err.code][0]).json({ error: { code: err.code, message: map[err.code][1] } });
  }
  console.error(`[Employees] ${fallbackCode}:`, err.message);
  return res.status(500).json({ error: { code: fallbackCode, message: fallbackMessage } });
}

router.get('/', requireStudioUser, async (req, res) => {
  try {
    res.json({ enabled: flags.isEnabled('EMPLOYEES'), toolCatalog: employees.TOOL_CATALOG, employees: employees.listEmployees() });
  } catch (err) {
    handle(res, err, 'EMPLOYEE_LIST_FAILED', '数字员工列表加载失败');
  }
});

router.get('/:key', requireStudioUser, async (req, res) => {
  try {
    const employee = employees.getEmployee(String(req.params.key));
    res.json({ enabled: flags.isEnabled('EMPLOYEES'), employee });
  } catch (err) {
    handle(res, err, 'EMPLOYEE_LOAD_FAILED', '数字员工加载失败');
  }
});

module.exports = router;
