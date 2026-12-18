import {createRoot} from 'react-dom/client'
import {connectPlugin} from '@fdunav/sdk'
import App from './App'
import './styles.css'

const container = document.getElementById('root')
if (container) {
    const root = createRoot(container)
    root.render(<div className="loading">正在连接 FduNav…</div>)
    void connectPlugin().then(client => {
        client.ready()
        root.render(<App client={client} />)
    }).catch(error => {
        root.render(<div className="loading">连接 FduNav 失败：{error instanceof Error ? error.message : '未知错误'}</div>)
    })
}
