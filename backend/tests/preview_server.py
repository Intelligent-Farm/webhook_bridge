"""Loopback-only visual QA fixture. Never imported by the production app.
Run .venv/Scripts/python.exe backend/tests/preview_server.py, open /__preview.
All readings and AI replies here are deterministic test data, not farm data.
"""
import csv
import io
import json
import math
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flask import Flask, Response, jsonify, redirect, request, session
from routes.views import views_bp, FRONTEND_DIST
from routes.auth import auth_bp
from core.ranges import RANGES
from preview_alerts import fixture as alert_fixture

app = Flask(__name__, static_folder=str(Path(FRONTEND_DIST) / 'assets'), static_url_path='/assets')
app.secret_key = 'isolated-preview-only'
app.register_blueprint(views_bp)
app.register_blueprint(auth_bp, url_prefix='/auth')
values = dict(temp=24.6, air_humi=67.2, soil_humi=36.8, light=6850, ph=6.7, co2=612)

def reading():
    return dict(time=datetime.now().isoformat(), **values)

@app.route('/__preview')
def preview():
    session['user_id'] = 999
    session['username'] = '预览管理员'
    return redirect('/dashboard')

@app.before_request
def fixtures():
    path = request.path
    if path in ('/auth/login', '/auth/register', '/auth/password') or (path == '/auth/profile' and request.method != 'GET'):
        return jsonify(code=503, message='测试预览不修改真实账户，请在正式服务中操作'), 503
    if path.startswith('/api/') and 'user_id' not in session:
        return jsonify(code=401, message='请先登录'), 401
    if path.startswith('/api/alerts'):
        return alert_fixture()
    if path == '/api/latest': return jsonify(reading())
    if path == '/api/stats': return jsonify({key: dict(avg=val, min=round(val * .85, 1), max=round(val * 1.15, 1)) for key, val in values.items()})
    if path == '/api/ranges': return jsonify(code=0, data=RANGES)
    if path == '/api/trend':
        fields = request.args.get('params', 'temp').split(',')[:2]
        if request.args.get('start') and request.args.get('end'):
            start = datetime.fromisoformat(request.args['start'].replace('Z', '+00:00'))
            end = datetime.fromisoformat(request.args['end'].replace('Z', '+00:00'))
            if start.tzinfo is not None:
                start, end = datetime.fromtimestamp(start.timestamp()), datetime.fromtimestamp(end.timestamp())
            labels = [(start + (end - start) * i / 59).strftime('%Y-%m-%d %H:%M:%S') for i in range(60)]
        else:
            labels = [(datetime.now() - timedelta(minutes=5 * (59-i))).strftime('%Y-%m-%d %H:%M:%S') for i in range(60)]
        datasets = {key: [round(values[key] * (1 + .08 * math.sin(i / 7) + .025 * math.sin(i / 2)), 1) for i in range(60)] for key in fields}
        return jsonify(labels=labels, full_labels=labels, datasets=datasets)
    if path == '/api/export':
        fields = request.args.get('params', 'temp').split(',')
        output = io.StringIO(); writer = csv.writer(output)
        writer.writerow(['Time'] + fields); writer.writerow([datetime.now().isoformat()] + [values[key] for key in fields])
        return Response(output.getvalue(), mimetype='text/csv', headers={'Content-Disposition': 'attachment; filename=preview.csv'})
    if path == '/api/stream':
        def stream():
            yield 'event: heartbeat\ndata: {}\n\n'
            while True:
                yield f'data: {json.dumps(reading())}\n\n'
                yield 'event: alerts\ndata: {"notifications":[]}\n\n'
                time.sleep(5)
        return Response(stream(), mimetype='text/event-stream', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})
    if path == '/api/ai/status': return jsonify(code=0, data=dict(configured=True, model='preview', base_url='', request_timeout_seconds=130))
    if path == '/api/ai/ask': return jsonify(code=0, data=dict(response='### 环境观察\n\n当前土壤湿度 **36.8%**，低于适宜范围。\n\n- 检查灌溉设备与土壤状况。\n- 小量补水后观察读数变化。\n\n这是界面测试用回复。', sensor_data=reading()))
    if path == '/api/devices/control' and request.method == 'POST':
        command = request.get_json(silent=True) or {}
        if set(command) == {'device', 'state'} and command.get('device') in {'fan', 'pump', 'light', 'valve', 'relay'} and type(command.get('state')) is int and command['state'] in (0, 1):
            return jsonify(code=0, message='预览指令已模拟发布', data=command)
        return jsonify(code=400, message='无效设备指令'), 400
    if path == '/auth/profile' and request.method == 'GET': return jsonify(code=0, data=dict(user_id=999, username=session.get('username', '预览管理员')))
    return None

@app.after_request
def label_fixture(response):
    if response.mimetype == 'text/html' and response.status_code == 200:
        response.direct_passthrough = False
        response.set_data(response.get_data().replace(b'</body>', '<div style="position:fixed;bottom:5px;right:10px;font-size:10px;color:#888;z-index:9999">测试数据预览</div></body>'.encode()))
    return response

if __name__ == '__main__':
    app.run(host='127.0.0.1', port=5055, debug=False, threaded=True)
