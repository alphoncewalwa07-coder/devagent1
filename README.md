# DevAgent - AI-Powered Full Stack Software Developer

DevAgent is a comprehensive AI-powered multiagent system for building software applications, similar to OpenHands in capabilities and UI design.

## Architecture

### Backend (Microservices)
- **API Gateway**: Authentication, routing, rate limiting
- **User Management**: User registration, authentication, tenant management
- **Project Management**: Multi-project support, file management
- **Agent Orchestration**: AI agent coordination and task distribution
- **Execution Engine**: Sandboxed code execution and container management
- **File Management**: Version control, file operations
- **Notification Service**: Real-time updates and notifications

### Frontend
- **React Application**: Modern UI similar to OpenHands
- **Real-time Communication**: WebSocket integration
- **Multi-tenant Support**: Tenant-aware UI components

## Features

- ✅ Microservices architecture with horizontal scaling
- ✅ Multi-tenant and multi-project support
- ✅ Production-ready deployment with Kubernetes
- ✅ Real-time collaboration
- ✅ Sandboxed code execution
- ✅ AI agent orchestration
- ✅ Comprehensive monitoring and logging

## Getting Started

### Development
```bash
# Start all services
docker-compose up -d

# Access the application
Frontend: http://localhost:3000
API Gateway: http://localhost:8000
```

### Production
```bash
# Deploy to Kubernetes
kubectl apply -f k8s/
```

## Technology Stack

### Backend
- Node.js/Express.js
- PostgreSQL (multi-tenant)
- Redis (caching)
- Docker & Kubernetes
- WebSocket (Socket.io)

### Frontend
- React 18
- TypeScript
- Tailwind CSS
- Socket.io Client
- Zustand (state management)

## License

MIT License