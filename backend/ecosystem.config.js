module.exports = {
  apps: [{
    name: 'kbitai-api',
    script: '/www/wwwroot/api.kbitai.com.cn/server.js',
    cwd: '/www/wwwroot/api.kbitai.com.cn',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    // [安全] 敏感配置（数据库密码、JWT 密钥、邮箱密码、API Key）
    // 一律从同目录 .env 文件加载（server.js 首行 dotenv.config() 自动读取），
    // 此处不再存放任何明文密码。
    env: {
      NODE_ENV: 'production',
      PORT: '3001'
    }
  }]
};
