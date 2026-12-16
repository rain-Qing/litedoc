/**
 * 共享的本地静态文件服务（Electron 桌面版与 `npm run serve` 极简 Web 版共用）。
 * 无第三方依赖，只托管一个目录（默认 dist/），仅 GET/HEAD。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream'
}

/** 为一个根目录生成 http.RequestListener；找不到的无扩展名路径回退 index.html */
export function createStaticHandler(root) {
  const rootDir = path.resolve(root)
  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' })
      res.end('Method Not Allowed')
      return
    }
    let pathname = '/'
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Bad Request')
      return
    }
    if (pathname.endsWith('/')) pathname += 'index.html'
    const resolved = path.resolve(rootDir, '.' + pathname)
    if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Forbidden')
      return
    }

    const serve = (filePath) => {
      fs.stat(filePath, (err, st) => {
        if (err || !st.isFile()) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('Not Found')
          return
        }
        const isIndex = path.basename(filePath) === 'index.html'
        res.writeHead(200, {
          'content-type': mimeOf(filePath),
          'content-length': st.size,
          'cache-control': isIndex ? 'no-cache' : 'public, max-age=3600',
        })
        if (req.method === 'HEAD') {
          res.end()
          return
        }
        const stream = fs.createReadStream(filePath)
        stream.on('error', () => res.destroy())
        stream.pipe(res)
      })
    }

    fs.stat(resolved, (err, st) => {
      if (!err && st.isDirectory()) {
        serve(path.join(resolved, 'index.html'))
        return
      }
      if (!err && st.isFile()) {
        serve(resolved)
        return
      }
      // 不存在：没有扩展名视为页面路由，回退 index.html
      if (!path.extname(pathname)) {
        serve(path.join(rootDir, 'index.html'))
        return
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Not Found')
    })
  }
}

function tryListen(handler, port, host) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler)
    const onError = (err) => {
      server.removeListener('listening', onListening)
      server.close(() => {})
      reject(err)
    }
    const onListening = () => {
      server.removeListener('error', onError)
      resolve(server)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

/**
 * 启动静态服务：优先 port，被占用则依次 +1（最多 maxTries 次）；port=0 交给系统分配。
 * 返回 { port, host, url, close() }。
 */
export async function startStaticServer({ root, port = 43117, host = '127.0.0.1', maxTries = 50 } = {}) {
  const handler = createStaticHandler(root)
  const startPort = Number.isInteger(port) && port >= 0 ? port : 43117
  const tries = startPort === 0 ? 1 : maxTries + 1
  let lastErr = null
  for (let i = 0; i < tries; i++) {
    const candidate = startPort === 0 ? 0 : startPort + i
    if (candidate > 65535) break
    try {
      const server = await tryListen(handler, candidate, host)
      const addr = server.address()
      const actualPort = typeof addr === 'object' && addr ? addr.port : candidate
      return {
        port: actualPort,
        host,
        url: `http://127.0.0.1:${actualPort}/`,
        close: () =>
          new Promise((resolve) => {
            if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
            server.close(() => resolve())
          }),
      }
    } catch (err) {
      lastErr = err
      if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) continue
      break
    }
  }
  throw lastErr ?? new Error('无法找到可用端口')
}