"""
视图路由模块 - SPA 页面分发与健康检查
"""
import os
from flask import Blueprint, jsonify, send_from_directory

# 项目根目录与构建产物目录
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FRONTEND_DIST = os.path.join(PROJECT_ROOT, 'frontend', 'dist')

views_bp = Blueprint('views', __name__)


@views_bp.route('/health')
def health():
    """健康检查接口"""
    return jsonify({"status": "ok"}), 200


@views_bp.route('/')
@views_bp.route('/dashboard')
@views_bp.route('/login')
@views_bp.route('/register')
def serve_spa():
    """统一分发 React SPA 单页应用"""
    if os.path.exists(os.path.join(FRONTEND_DIST, 'index.html')):
        return send_from_directory(FRONTEND_DIST, 'index.html')
    return jsonify({"error": "Frontend build not found. Please run 'npm run build' in frontend directory."}), 404


@views_bp.route('/leaf.svg')
def favicon():
    """Favicon 静态文件路由"""
    if os.path.exists(os.path.join(FRONTEND_DIST, 'leaf.svg')):
        return send_from_directory(FRONTEND_DIST, 'leaf.svg')
    return '', 204
