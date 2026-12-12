#!/usr/bin/env bash
set -euo pipefail

# Ubuntu 24.04 LTS Production Setup Script for Ahsan FX
if [ "$EUID" -ne 0 ]; then
  echo "Run as root (sudo bash infrastructure/scripts/deploy-ubuntu24.sh)"
  exit 1
fi

apt-get update && apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg ufw certbot

# Install Docker Engine + Compose Plugin
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Configure UFW firewall (SSH, HTTP, HTTPS only; MySQL 3306 stays private inside Docker bridge)
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "Docker and firewall configured. Next: configure .env, issue TLS via certbot, and run: docker compose up -d --build"
