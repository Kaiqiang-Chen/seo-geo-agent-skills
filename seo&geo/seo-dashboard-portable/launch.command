#!/bin/zsh
# 仅供 macOS 一键打开虚构演示预览（请勿直接在此 Skill 目录写入真实公司 snapshot.json；接入真实数据请先运行 scripts/scaffold.py 创建独立工程）
echo "提示：本脚本仅用于 macOS 快速体验虚构演示；接入真实数据请先运行 scripts/scaffold.py 初始化独立目录。"
cd -- "${0:A:h}/assets/template" || exit 1
node server.mjs
