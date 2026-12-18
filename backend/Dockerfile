FROM node:22-bookworm

WORKDIR /app

# Install Python, FFmpeg and libraries required by rembg/Pillow
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    python3-venv \
    ffmpeg \
    build-essential \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Node dependencies
COPY package*.json ./

RUN npm ci

# Python virtual environment
RUN python3 -m venv /opt/venv

ENV PATH="/opt/venv/bin:$PATH"

# Python dependencies used by Nash
RUN pip install --no-cache-dir \
    rembg \
    pillow \
    moviepy

# Copy application
COPY . .

# API port
EXPOSE 3000

CMD ["node", "server.js"]