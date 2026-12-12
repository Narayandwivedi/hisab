import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

// npm run dev       -> http://localhost:5180 (the mic works on localhost without https)
// npm run dev:phone -> https://<this PC's IP>:5180 for a phone on the same Wi-Fi
//                      (phones only allow the mic on https pages)
export default defineConfig(({ mode }) => {
  const phone = mode === 'phone'
  return {
    plugins: [react(), tailwindcss(), ...(phone ? [basicSsl()] : [])],
    server: {
      port: 5180,
      host: phone,
      // API calls go through this server, so a phone doesn't need to reach localhost:5002
      proxy: { '/api': { target: 'http://localhost:5002', changeOrigin: true } },
    },
  }
})
