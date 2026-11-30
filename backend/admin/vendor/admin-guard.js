/**
 * 后台统一登录守卫：
 * 任意接口返回 401 时，清除本地凭证并回到登录页，避免页面空白、控制台刷 401。
 * 用法：在后台页面 <head> 引入 vendor/admin-guard.js（需早于页面业务脚本）。
 */
(function () {
  var rawFetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    return rawFetch(input, init).then(function (response) {
      if (response.status === 401) {
        var onLoginPage = /\/admin\/(index\.html)?$/.test(location.pathname);
        localStorage.removeItem('admin_token');
        localStorage.removeItem('admin_user');
        if (!onLoginPage) location.href = 'index.html';
      }
      return response;
    });
  };
})();
