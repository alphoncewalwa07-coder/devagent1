# DevAgent Execution Engine

The Execution Engine is a core microservice of the DevAgent platform that provides secure, sandboxed code execution capabilities. It manages Docker containers, workspaces, and provides a comprehensive API for executing code in multiple programming languages.

## Features

### 🔒 Security
- **Sandboxed Execution**: All code runs in isolated Docker containers
- **Resource Limits**: Configurable memory, CPU, and disk space limits
- **Network Isolation**: Optional network access control
- **Code Analysis**: Security scanning for dangerous patterns and vulnerabilities
- **Command Filtering**: Blocked and allowed command lists
- **Input Validation**: Comprehensive validation of all inputs

### 🚀 Multi-Language Support
- **JavaScript/TypeScript**: Node.js runtime with npm support
- **Python**: Python 3.11 with pip and common libraries
- **Java**: OpenJDK 17 with Maven/Gradle support
- **Go**: Go 1.21 with module support
- **Rust**: Rust 1.75 with Cargo
- **C/C++**: GCC 13 compiler
- **C#**: .NET 8.0 SDK
- **PHP**: PHP 8.3
- **Ruby**: Ruby 3.2
- **Shell/Bash**: Alpine Linux shell

### 📁 Workspace Management
- **File Operations**: Create, read, update, delete files
- **Directory Structure**: Organized workspace layout
- **File Watching**: Real-time file change notifications
- **Archive Support**: ZIP and TAR archive creation/extraction
- **Storage Backends**: Local filesystem with S3/GCS support planned

### 📊 Monitoring & Analytics
- **Resource Monitoring**: Real-time CPU, memory, and disk usage
- **Performance Metrics**: Execution time, throughput, error rates
- **Session Management**: Track and manage execution sessions
- **Logging**: Comprehensive logging with structured data
- **Health Checks**: Service health monitoring

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Execution Engine                         │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────┐  ┌──────────────┐ │
│  │ ExecutionService│  │ ContainerService│  │WorkspaceService│ │
│  └─────────────────┘  └─────────────────┘  └──────────────┘ │
│  ┌─────────────────┐  ┌─────────────────┐                   │
│  │ SecurityService │  │ ExecutionSession│                   │
│  └─────────────────┘  └─────────────────┘                   │
├─────────────────────────────────────────────────────────────┤
│                     Docker Engine                           │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐           │
│  │ Container 1 │ │ Container 2 │ │ Container N │           │
│  └─────────────┘ └─────────────┘ └─────────────┘           │
└─────────────────────────────────────────────────────────────┘
```

## API Endpoints

### Session Management
- `POST /api/v1/execution/sessions` - Create execution session
- `GET /api/v1/execution/sessions` - List active sessions
- `GET /api/v1/execution/sessions/:id` - Get session details
- `POST /api/v1/execution/sessions/:id/initialize` - Initialize session
- `DELETE /api/v1/execution/sessions/:id` - Terminate session

### Code Execution
- `POST /api/v1/execution/sessions/:id/execute` - Execute code in session
- `POST /api/v1/execution/quick` - Quick code execution (temporary session)
- `POST /api/v1/execution/analyze` - Analyze code for security issues

### Monitoring
- `GET /api/v1/execution/sessions/:id/logs` - Get session logs
- `GET /api/v1/execution/sessions/:id/stats` - Get session statistics
- `GET /api/v1/execution/health` - Service health check

## Configuration

### Environment Variables

```bash
# Server Configuration
PORT=8004
HOST=0.0.0.0
NODE_ENV=development

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=devagent_execution
DB_USER=postgres
DB_PASSWORD=postgres

# Docker
DOCKER_SOCKET_PATH=/var/run/docker.sock
DOCKER_TIMEOUT=30000

# Execution Limits
MAX_MEMORY=512
MAX_CPUS=1.0
MAX_EXECUTION_TIME=300000
MAX_CONCURRENT_EXECUTIONS=10

# Security
ENABLE_SANDBOX=true
ALLOW_NETWORK_ACCESS=false
BLOCKED_COMMANDS=rm,rmdir,del,format,fdisk,mkfs,dd,sudo,su

# Storage
STORAGE_BASE_PATH=/tmp/devagent-execution
MAX_FILE_SIZE=10485760
```

### Container Images

The service uses Alpine-based Docker images for security and performance:

- **Node.js**: `node:18-alpine`
- **Python**: `python:3.11-alpine`
- **Java**: `openjdk:17-alpine`
- **Go**: `golang:1.21-alpine`
- **Rust**: `rust:1.75-alpine`
- **C/C++**: `gcc:13-alpine`
- **C#**: `mcr.microsoft.com/dotnet/sdk:8.0-alpine`
- **PHP**: `php:8.3-alpine`
- **Ruby**: `ruby:3.2-alpine`
- **Shell**: `alpine:3.18`

## Installation

### Prerequisites
- Node.js 18+
- Docker Engine
- PostgreSQL 13+
- Redis (optional, for caching)

### Setup

1. **Clone and install dependencies**:
```bash
cd backend/execution-engine
npm install
```

2. **Configure environment**:
```bash
cp .env.example .env
# Edit .env with your configuration
```

3. **Run database migrations**:
```bash
npm run migrate
```

4. **Start the service**:
```bash
# Development
npm run dev

# Production
npm run build
npm start
```

### Docker Setup

1. **Build image**:
```bash
docker build -t devagent/execution-engine .
```

2. **Run container**:
```bash
docker run -d \
  --name execution-engine \
  -p 8004:8004 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /tmp/devagent-execution:/tmp/devagent-execution \
  --env-file .env \
  devagent/execution-engine
```

## Usage Examples

### Create and Execute Code

```javascript
// Create session
const session = await fetch('/api/v1/execution/sessions', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    language: 'python',
    environment: 'default'
  })
});

// Initialize session
await fetch(`/api/v1/execution/sessions/${session.id}/initialize`, {
  method: 'POST'
});

// Execute code
const result = await fetch(`/api/v1/execution/sessions/${session.id}/execute`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    language: 'python',
    code: 'print("Hello, World!")',
    timeout: 30000
  })
});
```

### Quick Execution

```javascript
const result = await fetch('/api/v1/execution/quick', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    language: 'javascript',
    code: 'console.log("Hello, World!");',
    timeout: 10000
  })
});
```

### Code Analysis

```javascript
const analysis = await fetch('/api/v1/execution/analyze', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    language: 'python',
    code: 'import os; os.system("rm -rf /")'  // This will be flagged
  })
});
```

## Security Considerations

### Container Security
- **Read-only root filesystem** (configurable)
- **No new privileges** flag set
- **Dropped capabilities** (ALL by default)
- **Resource limits** enforced
- **Network isolation** by default
- **Temporary filesystem** for /tmp

### Code Security
- **Pattern matching** for dangerous code
- **Import/require analysis** for suspicious modules
- **Hardcoded secret detection**
- **Command injection prevention**
- **File system access control**

### Network Security
- **No network access** by default
- **Configurable network policies**
- **Blocked domain lists**
- **Port restrictions**

## Monitoring

### Metrics
- Active sessions count
- Resource usage (CPU, memory, disk)
- Execution success/failure rates
- Average execution times
- Container lifecycle events

### Logging
- Structured JSON logging
- Request/response logging
- Security event logging
- Performance metrics
- Error tracking

### Health Checks
- Database connectivity
- Docker daemon status
- Resource availability
- Active session monitoring

## Development

### Project Structure
```
src/
├── config/           # Configuration management
├── models/           # Data models and repositories
├── services/         # Business logic services
├── controllers/      # HTTP request handlers
├── routes/           # API route definitions
├── middleware/       # Express middleware
├── database/         # Database migrations and setup
└── utils/            # Utility functions
```

### Testing
```bash
# Run tests
npm test

# Run tests with coverage
npm run test:coverage

# Run integration tests
npm run test:integration
```

### Debugging
```bash
# Enable debug logging
DEBUG=devagent:execution-engine npm run dev

# Docker container debugging
docker logs execution-engine
docker exec -it execution-engine sh
```

## Troubleshooting

### Common Issues

1. **Docker connection failed**
   - Check Docker daemon is running
   - Verify socket path in configuration
   - Check user permissions for Docker socket

2. **Container creation failed**
   - Ensure Docker images are available
   - Check resource limits
   - Verify network configuration

3. **Database connection failed**
   - Check PostgreSQL is running
   - Verify connection parameters
   - Run database migrations

4. **High memory usage**
   - Check active session count
   - Review container resource limits
   - Monitor for memory leaks

### Performance Tuning

1. **Container Optimization**
   - Use smaller base images
   - Implement container pooling
   - Optimize image layers

2. **Resource Management**
   - Tune memory limits
   - Adjust CPU quotas
   - Implement cleanup policies

3. **Database Optimization**
   - Add appropriate indexes
   - Optimize query patterns
   - Implement connection pooling

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## License

This project is part of the DevAgent platform and is licensed under the MIT License.