进口 HTTP"http"导入http；从……起'http';
进口 HTTPS从……起'https';
进口 { URL } 从……起'url';

Constdefault_UPSTREAM_BASE_URL='https://api.cline.bot/api/v1';
Const港口=过程.env.港口||3000;

Const路由=新的地图([
  ['/聊天/完成', { 方法: 'POST', 上游路径: '聊天/完成' }],
  ['/models', { 方法: 'GET', 上游路径: 'models' }],
]);

功能getCorsHeaders() {
  返回 {
    '访问控制允许来源': '*',
    '访问控制允许方法': '获取、POST、选项',
    '访问控制允许标题': '授权，内容类型，接受',
    '内容类型': 'application/json；charset=utf-8',
  };
}

功能normalizePath(路径名) {
  如果 (路径名==='/') 返回 路径名;
  返回 路径名.取代(/\/+$/, '');
}

功能proxyRequest(req, res) {
  ConstcorsHeaders=getCorsHeaders();
  Const路径名=normalizePath(新的URL(req.URL, 'http://${req.页眉.主办}‘).路径名)；

  控制台.日志(`[${新的日期().toISOString()}]${req.方法} ${路径名}`);

  // 健康检查
  如果 (路径名==='/健康') {
    res.WriteHead(200, corsHeaders);
    res.结束(JSON.使字符串化({ 好的: 正确, 上游: 'ollama-api-v1' }));
    return;
  }

  // CORS 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

  // 检查路由
  const route = ROUTES.get(pathname);
  if (!route) {
    console.log(`[ERROR] 路由未找到: ${pathname}`);
    res.writeHead(404, corsHeaders);
    res.end(JSON.stringify({ error: '未知路径' }));
    return;
  }

  if (req.method !== route.method) {
    console.log(`[ERROR] 方法不允许: ${req.method}, 期望: ${route.method}`);
    res.writeHead(405, corsHeaders);
    res.end(JSON.stringify({ error: '方法不允许' }));
    return;
  }

  // 构建上游 URL
  const upstreamPathFull = `${DEFAULT_UPSTREAM_BASE_URL}/${route.upstreamPath}`;
  console.log(`[UPSTREAM] ${req.method} ${upstreamPathFull}`);

  // 构建上游请求头
  const upstreamHeaders = {};
  
  if (req.headers['content-type']) {
    upstreamHeaders['Content-Type'] = req.headers['content-type'];
  } else if (req.method !== 'GET') {
    upstreamHeaders['Content-Type'] = 'application/json';
  }

  if (req.headers.authorization) {
    upstreamHeaders['Authorization'] = req.headers.authorization;
  }

  // 解析 URL
  let upstreamUrlObj;
  try {
    upstreamUrlObj = new URL(upstreamPathFull);
  } catch (e) {
    console.error(`[ERROR] URL 解析失败: ${upstreamPathFull}`, e.message);
    res.writeHead(400, corsHeaders);
    res.end(JSON.stringify({ error: 'URL 格式错误', details: e.message }));
    return;
  }

  const protocol = upstreamUrlObj.protocol === 'https:' ? https : http;
  const port = upstreamUrlObj.port || (upstreamUrlObj.protocol === 'https:' ? 443 : 80);

  console.log(`[REQUEST] ${upstreamUrlObj.hostname}:${port}${upstreamUrlObj.pathname}`);

  // 转发请求
  const proxyReq = protocol.request(
    {
      hostname: upstreamUrlObj.hostname,
      port: port,
      path: upstreamUrlObj.pathname + upstreamUrlObj.search,
      method: req.method,
      headers: upstreamHeaders,
      timeout: 600000, // 600 秒
    },
    (proxyRes) => {
      console.log(`[RESPONSE] Status: ${proxyRes.statusCode}`);
      
      let responseBody = '';

      proxyRes.on('data', (chunk) => {
        responseBody += chunk;
      });

      proxyRes.on('end', () => {
        let finalBody = responseBody;

        // 尝试转换响应格式
        try {
          const jsonData = JSON.parse(responseBody);
          
          if (jsonData.data && jsonData.data.choices) {
            console.log(`[FORMAT] 转换为 OpenAI 格式`);
            finalBody = JSON.stringify(jsonData.data);
          }
        } catch (e) {
          // 保持原样
        }

        const responseHeaders = {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
        };

        res.writeHead(proxyRes.statusCode || 200, responseHeaders);
        res.end(finalBody);
      });
    }
  );

  proxyReq.on('error', (error) => {
    console.error(`[ERROR] 代理请求失败:`, error.code, error.message);
    res.writeHead(502, corsHeaders);
    res.end(JSON.stringify({
      error: '上游请求失败',
      message: error.message,
    }));
  });

  proxyReq.on('timeout', () => {
    console.error(`[ERROR] 代理请求超时`);
    proxyReq.destroy();
    res.writeHead(504, corsHeaders);
    res.end(JSON.stringify({
      error: '网关超时',
      message: '上游服务器响应超时',
    }));
  });

  // 转发请求体
  if (req.method !== 'GET') {
    req.on('data', (chunk) => {
      proxyReq.write(chunk);
    });
    req.on('end', () => {
      proxyReq.end();
    });
  } else {
    proxyReq.end();
  }
}

// 启动服务器
const server = http.createServer(proxyRequest);
server.listen(PORT, () => {
  console.log(`✅ 中转服务器运行在端口 ${PORT}`);
  console.log(`📡 上游服务: ${DEFAULT_UPSTREAM_BASE_URL}`);
});
