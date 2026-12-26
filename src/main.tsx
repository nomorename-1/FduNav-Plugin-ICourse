import {createRoot} from 'react-dom/client'
import {connect} from '@fdunav/sdk'
import {createHostClient} from './host'
import App from './App'
import './styles.css'

const container = document.getElementById('root')
if (container) {
    const root = createRoot(container)
    root.render(<div className="loading">正在连接 FduNav…</div>)
    void connect().then(ctx => {
        root.render(<App client={createHostClient(ctx)} />)
    }).catch(error => {
        root.render(<div className="loading">连接 FduNav 失败：{error instanceof Error ? error.message : '未知错误'}</div>)
    })
}
