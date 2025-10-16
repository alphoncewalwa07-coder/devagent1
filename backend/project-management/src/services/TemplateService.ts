import { logger } from '@devagent/shared';

export interface TemplateFile {
  path: string;
  name: string;
  type: 'file' | 'directory';
  content?: string;
  mimeType?: string;
  executable?: boolean;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  language: string;
  framework?: string;
  tags: string[];
  files: TemplateFile[];
  settings: {
    language: string;
    framework?: string;
    buildTool?: string;
    packageManager?: string;
    features: string[];
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };
}

export class TemplateService {
  private templates: Map<string, ProjectTemplate> = new Map();

  constructor() {
    this.initializeTemplates();
  }

  private initializeTemplates(): void {
    // React TypeScript Template
    this.templates.set('react-typescript', {
      id: 'react-typescript',
      name: 'React TypeScript',
      description: 'Modern React application with TypeScript, Vite, and Tailwind CSS',
      category: 'frontend',
      language: 'typescript',
      framework: 'react',
      tags: ['react', 'typescript', 'vite', 'tailwind'],
      files: [
        {
          path: 'package.json',
          name: 'package.json',
          type: 'file',
          content: JSON.stringify({
            name: 'react-typescript-app',
            version: '1.0.0',
            type: 'module',
            scripts: {
              dev: 'vite',
              build: 'tsc && vite build',
              preview: 'vite preview',
              lint: 'eslint . --ext ts,tsx --report-unused-disable-directives --max-warnings 0'
            },
            dependencies: {
              react: '^18.2.0',
              'react-dom': '^18.2.0'
            },
            devDependencies: {
              '@types/react': '^18.2.15',
              '@types/react-dom': '^18.2.7',
              '@typescript-eslint/eslint-plugin': '^6.0.0',
              '@typescript-eslint/parser': '^6.0.0',
              '@vitejs/plugin-react': '^4.0.3',
              autoprefixer: '^10.4.14',
              eslint: '^8.45.0',
              'eslint-plugin-react-hooks': '^4.6.0',
              'eslint-plugin-react-refresh': '^0.4.3',
              postcss: '^8.4.27',
              tailwindcss: '^3.3.3',
              typescript: '^5.0.2',
              vite: '^4.4.5'
            }
          }, null, 2),
          mimeType: 'application/json'
        },
        {
          path: 'tsconfig.json',
          name: 'tsconfig.json',
          type: 'file',
          content: JSON.stringify({
            compilerOptions: {
              target: 'ES2020',
              useDefineForClassFields: true,
              lib: ['ES2020', 'DOM', 'DOM.Iterable'],
              module: 'ESNext',
              skipLibCheck: true,
              moduleResolution: 'bundler',
              allowImportingTsExtensions: true,
              resolveJsonModule: true,
              isolatedModules: true,
              noEmit: true,
              jsx: 'react-jsx',
              strict: true,
              noUnusedLocals: true,
              noUnusedParameters: true,
              noFallthroughCasesInSwitch: true
            },
            include: ['src'],
            references: [{ path: './tsconfig.node.json' }]
          }, null, 2),
          mimeType: 'application/json'
        },
        {
          path: 'vite.config.ts',
          name: 'vite.config.ts',
          type: 'file',
          content: `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000
  }
})`,
          mimeType: 'application/typescript'
        },
        {
          path: 'src',
          name: 'src',
          type: 'directory'
        },
        {
          path: 'src/App.tsx',
          name: 'App.tsx',
          type: 'file',
          content: `import React from 'react'
import './App.css'

function App() {
  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center">
      <div className="max-w-md mx-auto bg-white rounded-xl shadow-md overflow-hidden">
        <div className="p-8">
          <div className="uppercase tracking-wide text-sm text-indigo-500 font-semibold">
            DevAgent Project
          </div>
          <h1 className="block mt-1 text-lg leading-tight font-medium text-black">
            React TypeScript App
          </h1>
          <p className="mt-2 text-gray-500">
            Your new React TypeScript project is ready to go!
          </p>
          <button className="mt-4 bg-indigo-500 hover:bg-indigo-700 text-white font-bold py-2 px-4 rounded">
            Get Started
          </button>
        </div>
      </div>
    </div>
  )
}

export default App`,
          mimeType: 'application/typescript'
        },
        {
          path: 'src/main.tsx',
          name: 'main.tsx',
          type: 'file',
          content: `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)`,
          mimeType: 'application/typescript'
        },
        {
          path: 'src/index.css',
          name: 'index.css',
          type: 'file',
          content: `@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen',
    'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue',
    sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}`,
          mimeType: 'text/css'
        },
        {
          path: 'index.html',
          name: 'index.html',
          type: 'file',
          content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/vite.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>React TypeScript App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,
          mimeType: 'text/html'
        }
      ],
      settings: {
        language: 'typescript',
        framework: 'react',
        buildTool: 'vite',
        packageManager: 'npm',
        features: ['typescript', 'react', 'tailwind', 'vite'],
        dependencies: {
          react: '^18.2.0',
          'react-dom': '^18.2.0'
        },
        devDependencies: {
          '@types/react': '^18.2.15',
          '@types/react-dom': '^18.2.7',
          '@vitejs/plugin-react': '^4.0.3',
          typescript: '^5.0.2',
          vite: '^4.4.5',
          tailwindcss: '^3.3.3'
        }
      }
    });

    // Node.js Express API Template
    this.templates.set('nodejs-express', {
      id: 'nodejs-express',
      name: 'Node.js Express API',
      description: 'RESTful API with Express.js, TypeScript, and PostgreSQL',
      category: 'backend',
      language: 'typescript',
      framework: 'express',
      tags: ['nodejs', 'express', 'typescript', 'api', 'postgresql'],
      files: [
        {
          path: 'package.json',
          name: 'package.json',
          type: 'file',
          content: JSON.stringify({
            name: 'nodejs-express-api',
            version: '1.0.0',
            description: 'Node.js Express API with TypeScript',
            main: 'dist/index.js',
            scripts: {
              build: 'tsc',
              start: 'node dist/index.js',
              dev: 'ts-node-dev --respawn --transpile-only src/index.ts',
              test: 'jest',
              'test:watch': 'jest --watch'
            },
            dependencies: {
              express: '^4.18.2',
              cors: '^2.8.5',
              helmet: '^7.1.0',
              dotenv: '^16.3.1',
              pg: '^8.11.3'
            },
            devDependencies: {
              '@types/node': '^20.8.0',
              '@types/express': '^4.17.20',
              '@types/cors': '^2.8.15',
              '@types/pg': '^8.10.7',
              typescript: '^5.2.2',
              'ts-node-dev': '^2.0.0',
              jest: '^29.7.0',
              '@types/jest': '^29.5.6'
            }
          }, null, 2),
          mimeType: 'application/json'
        },
        {
          path: 'tsconfig.json',
          name: 'tsconfig.json',
          type: 'file',
          content: JSON.stringify({
            compilerOptions: {
              target: 'ES2020',
              module: 'commonjs',
              lib: ['ES2020'],
              outDir: './dist',
              rootDir: './src',
              strict: true,
              esModuleInterop: true,
              skipLibCheck: true,
              forceConsistentCasingInFileNames: true,
              resolveJsonModule: true
            },
            include: ['src/**/*'],
            exclude: ['node_modules', 'dist']
          }, null, 2),
          mimeType: 'application/json'
        },
        {
          path: 'src',
          name: 'src',
          type: 'directory'
        },
        {
          path: 'src/index.ts',
          name: 'index.ts',
          type: 'file',
          content: `import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Routes
app.get('/', (req, res) => {
  res.json({
    message: 'Welcome to Node.js Express API',
    version: '1.0.0',
    timestamp: new Date().toISOString()
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

// Error handling
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

app.listen(PORT, () => {
  console.log(\`Server is running on port \${PORT}\`);
});`,
          mimeType: 'application/typescript'
        },
        {
          path: '.env.example',
          name: '.env.example',
          type: 'file',
          content: `PORT=3000
NODE_ENV=development
DATABASE_URL=postgresql://username:password@localhost:5432/database`,
          mimeType: 'text/plain'
        }
      ],
      settings: {
        language: 'typescript',
        framework: 'express',
        buildTool: 'tsc',
        packageManager: 'npm',
        features: ['typescript', 'express', 'cors', 'helmet', 'postgresql'],
        dependencies: {
          express: '^4.18.2',
          cors: '^2.8.5',
          helmet: '^7.1.0',
          dotenv: '^16.3.1'
        },
        devDependencies: {
          '@types/node': '^20.8.0',
          '@types/express': '^4.17.20',
          typescript: '^5.2.2',
          'ts-node-dev': '^2.0.0'
        }
      }
    });

    // Python FastAPI Template
    this.templates.set('python-fastapi', {
      id: 'python-fastapi',
      name: 'Python FastAPI',
      description: 'Modern Python API with FastAPI, SQLAlchemy, and PostgreSQL',
      category: 'backend',
      language: 'python',
      framework: 'fastapi',
      tags: ['python', 'fastapi', 'sqlalchemy', 'postgresql', 'api'],
      files: [
        {
          path: 'requirements.txt',
          name: 'requirements.txt',
          type: 'file',
          content: `fastapi==0.104.1
uvicorn[standard]==0.24.0
sqlalchemy==2.0.23
psycopg2-binary==2.9.9
pydantic==2.5.0
python-dotenv==1.0.0
alembic==1.12.1`,
          mimeType: 'text/plain'
        },
        {
          path: 'main.py',
          name: 'main.py',
          type: 'file',
          content: `from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import os
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(
    title="Python FastAPI",
    description="Modern Python API with FastAPI",
    version="1.0.0"
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
async def root():
    return {
        "message": "Welcome to Python FastAPI",
        "version": "1.0.0",
        "docs": "/docs"
    }

@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "python-fastapi"
    }

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.getenv("PORT", 8000)),
        reload=True
    )`,
          mimeType: 'text/x-python'
        },
        {
          path: '.env.example',
          name: '.env.example',
          type: 'file',
          content: `PORT=8000
DATABASE_URL=postgresql://username:password@localhost:5432/database
SECRET_KEY=your-secret-key-here`,
          mimeType: 'text/plain'
        }
      ],
      settings: {
        language: 'python',
        framework: 'fastapi',
        packageManager: 'pip',
        features: ['fastapi', 'sqlalchemy', 'postgresql', 'cors'],
        dependencies: {
          fastapi: '0.104.1',
          uvicorn: '0.24.0',
          sqlalchemy: '2.0.23',
          'psycopg2-binary': '2.9.9'
        },
        devDependencies: {}
      }
    });

    logger.info('Templates initialized', { count: this.templates.size });
  }

  getAvailableTemplates(): ProjectTemplate[] {
    return Array.from(this.templates.values());
  }

  getTemplate(id: string): ProjectTemplate | null {
    return this.templates.get(id) || null;
  }

  getTemplatesByCategory(category: string): ProjectTemplate[] {
    return Array.from(this.templates.values()).filter(
      template => template.category === category
    );
  }

  getTemplatesByLanguage(language: string): ProjectTemplate[] {
    return Array.from(this.templates.values()).filter(
      template => template.language === language
    );
  }

  async getTemplateFiles(templateId: string): Promise<TemplateFile[]> {
    const template = this.templates.get(templateId);
    if (!template) {
      throw new Error(`Template not found: ${templateId}`);
    }

    return template.files;
  }

  getTemplateSettings(templateId: string): any {
    const template = this.templates.get(templateId);
    if (!template) {
      throw new Error(`Template not found: ${templateId}`);
    }

    return template.settings;
  }

  searchTemplates(query: string): ProjectTemplate[] {
    const searchTerm = query.toLowerCase();
    
    return Array.from(this.templates.values()).filter(template => 
      template.name.toLowerCase().includes(searchTerm) ||
      template.description.toLowerCase().includes(searchTerm) ||
      template.language.toLowerCase().includes(searchTerm) ||
      template.framework?.toLowerCase().includes(searchTerm) ||
      template.tags.some(tag => tag.toLowerCase().includes(searchTerm))
    );
  }

  validateTemplate(template: ProjectTemplate): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!template.id || template.id.trim() === '') {
      errors.push('Template ID is required');
    }

    if (!template.name || template.name.trim() === '') {
      errors.push('Template name is required');
    }

    if (!template.language || template.language.trim() === '') {
      errors.push('Template language is required');
    }

    if (!template.files || template.files.length === 0) {
      errors.push('Template must have at least one file');
    }

    // Validate file paths
    const paths = new Set<string>();
    for (const file of template.files || []) {
      if (!file.path || file.path.trim() === '') {
        errors.push('All files must have a valid path');
        continue;
      }

      if (paths.has(file.path)) {
        errors.push(`Duplicate file path: ${file.path}`);
      }
      paths.add(file.path);

      if (file.type === 'file' && !file.content) {
        errors.push(`File content is required for: ${file.path}`);
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  addCustomTemplate(template: ProjectTemplate): boolean {
    const validation = this.validateTemplate(template);
    if (!validation.isValid) {
      throw new Error(`Invalid template: ${validation.errors.join(', ')}`);
    }

    if (this.templates.has(template.id)) {
      throw new Error(`Template already exists: ${template.id}`);
    }

    this.templates.set(template.id, template);
    logger.info('Custom template added', { templateId: template.id, name: template.name });
    
    return true;
  }

  updateTemplate(templateId: string, updates: Partial<ProjectTemplate>): boolean {
    const existingTemplate = this.templates.get(templateId);
    if (!existingTemplate) {
      throw new Error(`Template not found: ${templateId}`);
    }

    const updatedTemplate = { ...existingTemplate, ...updates };
    const validation = this.validateTemplate(updatedTemplate);
    
    if (!validation.isValid) {
      throw new Error(`Invalid template update: ${validation.errors.join(', ')}`);
    }

    this.templates.set(templateId, updatedTemplate);
    logger.info('Template updated', { templateId, updates: Object.keys(updates) });
    
    return true;
  }

  removeTemplate(templateId: string): boolean {
    const deleted = this.templates.delete(templateId);
    if (deleted) {
      logger.info('Template removed', { templateId });
    }
    return deleted;
  }
}