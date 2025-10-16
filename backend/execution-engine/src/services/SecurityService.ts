import { CreateExecutionSessionData } from '../models/ExecutionSession';
import { config } from '../config';
import { logger } from '@devagent/shared';

export interface SecurityViolation {
  type: 'command' | 'code' | 'resource' | 'network' | 'file';
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  details?: any;
}

export interface CodeAnalysisResult {
  safe: boolean;
  violations: SecurityViolation[];
  suggestions: string[];
}

export class SecurityService {
  private dangerousPatterns: Map<string, RegExp[]> = new Map();
  private suspiciousCommands: Set<string> = new Set();
  private blockedDomains: Set<string> = new Set();

  constructor() {
    this.initializeSecurityRules();
  }

  async validateSessionRequest(data: CreateExecutionSessionData): Promise<void> {
    const violations: SecurityViolation[] = [];

    // Check resource limits
    if (data.configuration?.memory && data.configuration.memory > config.execution.maxMemory) {
      violations.push({
        type: 'resource',
        severity: 'high',
        message: `Memory limit exceeds maximum allowed: ${data.configuration.memory}MB > ${config.execution.maxMemory}MB`
      });
    }

    if (data.configuration?.cpus && data.configuration.cpus > config.execution.maxCpus) {
      violations.push({
        type: 'resource',
        severity: 'high',
        message: `CPU limit exceeds maximum allowed: ${data.configuration.cpus} > ${config.execution.maxCpus}`
      });
    }

    if (data.configuration?.timeout && data.configuration.timeout > config.execution.maxExecutionTime) {
      violations.push({
        type: 'resource',
        severity: 'medium',
        message: `Timeout exceeds maximum allowed: ${data.configuration.timeout}ms > ${config.execution.maxExecutionTime}ms`
      });
    }

    // Check network access
    if (data.configuration?.networkAccess && !config.execution.allowNetworkAccess) {
      violations.push({
        type: 'network',
        severity: 'high',
        message: 'Network access is not allowed in this environment'
      });
    }

    // Check file system access
    if (data.configuration?.volumes && data.configuration.volumes.length > 0 && !config.execution.allowFileSystem) {
      violations.push({
        type: 'file',
        severity: 'high',
        message: 'File system mounting is not allowed in this environment'
      });
    }

    if (violations.length > 0) {
      const criticalViolations = violations.filter(v => v.severity === 'critical');
      const highViolations = violations.filter(v => v.severity === 'high');

      if (criticalViolations.length > 0 || highViolations.length > 0) {
        logger.warn('Security violations detected in session request', {
          violations,
          userId: data.userId,
          tenantId: data.tenantId
        });
        
        throw new Error(`Security violations detected: ${violations.map(v => v.message).join(', ')}`);
      }
    }
  }

  async validateCode(code: string, language: string): Promise<CodeAnalysisResult> {
    const violations: SecurityViolation[] = [];
    const suggestions: string[] = [];

    try {
      // Check for dangerous patterns
      const patterns = this.dangerousPatterns.get(language.toLowerCase()) || [];
      
      for (const pattern of patterns) {
        const matches = code.match(pattern);
        if (matches) {
          violations.push({
            type: 'code',
            severity: 'high',
            message: `Potentially dangerous code pattern detected: ${matches[0]}`,
            details: { pattern: pattern.source, matches }
          });
        }
      }

      // Check for suspicious imports/requires
      const suspiciousImports = this.detectSuspiciousImports(code, language);
      violations.push(...suspiciousImports);

      // Check for hardcoded secrets
      const secretViolations = this.detectHardcodedSecrets(code);
      violations.push(...secretViolations);

      // Check for network operations
      const networkViolations = this.detectNetworkOperations(code, language);
      violations.push(...networkViolations);

      // Check for file system operations
      const fileViolations = this.detectFileSystemOperations(code, language);
      violations.push(...fileViolations);

      // Check for system commands
      const commandViolations = this.detectSystemCommands(code, language);
      violations.push(...commandViolations);

      // Generate suggestions
      if (violations.length > 0) {
        suggestions.push('Review and remove potentially dangerous code patterns');
        suggestions.push('Use environment variables for sensitive data instead of hardcoding');
        suggestions.push('Limit network and file system operations to necessary ones only');
      }

      const result: CodeAnalysisResult = {
        safe: violations.filter(v => v.severity === 'critical' || v.severity === 'high').length === 0,
        violations,
        suggestions
      };

      logger.info('Code security analysis completed', {
        language,
        codeLength: code.length,
        violationsCount: violations.length,
        safe: result.safe
      });

      return result;
    } catch (error) {
      logger.error('Code security analysis failed', {
        language,
        error: (error as Error).message
      });
      
      return {
        safe: false,
        violations: [{
          type: 'code',
          severity: 'critical',
          message: 'Security analysis failed - code execution blocked'
        }],
        suggestions: ['Fix code syntax errors and try again']
      };
    }
  }

  async analyzeCode(code: string, language: string): Promise<string[]> {
    const analysis = await this.validateCode(code, language);
    return analysis.violations.map(v => v.message);
  }

  validateCommand(command: string[]): void {
    const blockedCommands = config.execution.blockedCommands;
    const allowedCommands = config.execution.allowedCommands;

    // Check if command is in blocked list
    for (const blocked of blockedCommands) {
      if (command.some(arg => arg.toLowerCase().includes(blocked.toLowerCase()))) {
        throw new Error(`Blocked command detected: ${blocked}`);
      }
    }

    // If allowed commands are specified, check if command is allowed
    if (allowedCommands.length > 0) {
      const isAllowed = allowedCommands.some(allowed => 
        command[0].toLowerCase().includes(allowed.toLowerCase())
      );
      
      if (!isAllowed) {
        throw new Error(`Command not in allowed list: ${command[0]}`);
      }
    }

    // Check for suspicious command patterns
    const commandString = command.join(' ').toLowerCase();
    
    const suspiciousPatterns = [
      /rm\s+-rf\s+\//, // Dangerous rm commands
      /dd\s+if=.*of=/, // Disk operations
      /mkfs/, // Format filesystem
      /fdisk/, // Disk partitioning
      /mount/, // Mount operations
      /umount/, // Unmount operations
      /sudo/, // Privilege escalation
      /su\s/, // Switch user
      /passwd/, // Password changes
      /useradd/, // User management
      /userdel/, // User management
      /chmod\s+777/, // Dangerous permissions
      /chown\s+root/, // Ownership changes
      /curl.*\|\s*sh/, // Pipe to shell
      /wget.*\|\s*sh/, // Pipe to shell
      /nc\s+-l/, // Netcat listener
      /ncat\s+-l/, // Ncat listener
      /socat/, // Socket operations
      /iptables/, // Firewall rules
      /systemctl/, // System service control
      /service\s/, // Service control
      /crontab/, // Cron job management
    ];

    for (const pattern of suspiciousPatterns) {
      if (pattern.test(commandString)) {
        throw new Error(`Suspicious command pattern detected: ${command.join(' ')}`);
      }
    }
  }

  sanitizeEnvironmentVariables(env: Record<string, string>): Record<string, string> {
    const sanitized: Record<string, string> = {};
    const dangerousVars = ['PATH', 'LD_LIBRARY_PATH', 'LD_PRELOAD', 'HOME', 'USER', 'SHELL'];

    for (const [key, value] of Object.entries(env)) {
      // Skip dangerous environment variables
      if (dangerousVars.includes(key.toUpperCase())) {
        logger.warn('Dangerous environment variable filtered', { key });
        continue;
      }

      // Sanitize value
      const sanitizedValue = this.sanitizeString(value);
      if (sanitizedValue !== value) {
        logger.warn('Environment variable value sanitized', { key });
      }

      sanitized[key] = sanitizedValue;
    }

    return sanitized;
  }

  private initializeSecurityRules(): void {
    // JavaScript/TypeScript dangerous patterns
    this.dangerousPatterns.set('javascript', [
      /eval\s*\(/gi,
      /Function\s*\(/gi,
      /setTimeout\s*\(\s*["'`][^"'`]*["'`]/gi,
      /setInterval\s*\(\s*["'`][^"'`]*["'`]/gi,
      /document\.write\s*\(/gi,
      /innerHTML\s*=/gi,
      /outerHTML\s*=/gi,
      /execCommand\s*\(/gi,
      /importScripts\s*\(/gi,
      /postMessage\s*\(/gi,
      /localStorage\./gi,
      /sessionStorage\./gi,
      /indexedDB\./gi,
      /webkitRequestFileSystem/gi,
      /requestFileSystem/gi,
    ]);

    this.dangerousPatterns.set('typescript', this.dangerousPatterns.get('javascript') || []);

    // Python dangerous patterns
    this.dangerousPatterns.set('python', [
      /exec\s*\(/gi,
      /eval\s*\(/gi,
      /compile\s*\(/gi,
      /__import__\s*\(/gi,
      /getattr\s*\(/gi,
      /setattr\s*\(/gi,
      /delattr\s*\(/gi,
      /globals\s*\(\s*\)/gi,
      /locals\s*\(\s*\)/gi,
      /vars\s*\(/gi,
      /dir\s*\(/gi,
      /open\s*\(/gi,
      /file\s*\(/gi,
      /input\s*\(/gi,
      /raw_input\s*\(/gi,
      /subprocess\./gi,
      /os\.system/gi,
      /os\.popen/gi,
      /os\.spawn/gi,
      /os\.exec/gi,
      /commands\./gi,
      /pickle\.loads/gi,
      /marshal\.loads/gi,
      /ctypes\./gi,
    ]);

    // Java dangerous patterns
    this.dangerousPatterns.set('java', [
      /Runtime\.getRuntime\(\)\.exec/gi,
      /ProcessBuilder/gi,
      /System\.exit/gi,
      /System\.gc/gi,
      /Class\.forName/gi,
      /Method\.invoke/gi,
      /Constructor\.newInstance/gi,
      /Unsafe\./gi,
      /sun\.misc\.Unsafe/gi,
      /java\.lang\.reflect\./gi,
      /java\.io\.File/gi,
      /java\.io\.FileInputStream/gi,
      /java\.io\.FileOutputStream/gi,
      /java\.nio\.file\./gi,
      /java\.net\.Socket/gi,
      /java\.net\.ServerSocket/gi,
      /java\.net\.URL/gi,
      /java\.net\.URLConnection/gi,
    ]);

    // Shell/Bash dangerous patterns
    this.dangerousPatterns.set('shell', [
      /rm\s+-rf/gi,
      /dd\s+if=/gi,
      /mkfs/gi,
      /fdisk/gi,
      /format/gi,
      /del\s+\/[sq]/gi,
      /sudo/gi,
      /su\s/gi,
      /passwd/gi,
      /chmod\s+777/gi,
      /chown\s+root/gi,
      /curl.*\|\s*sh/gi,
      /wget.*\|\s*sh/gi,
      /nc\s+-l/gi,
      /netcat\s+-l/gi,
      /iptables/gi,
      /systemctl/gi,
      /service\s/gi,
      /crontab/gi,
      /at\s+/gi,
      /batch/gi,
    ]);

    this.dangerousPatterns.set('bash', this.dangerousPatterns.get('shell') || []);

    // Suspicious commands
    this.suspiciousCommands.add('rm');
    this.suspiciousCommands.add('rmdir');
    this.suspiciousCommands.add('del');
    this.suspiciousCommands.add('format');
    this.suspiciousCommands.add('fdisk');
    this.suspiciousCommands.add('mkfs');
    this.suspiciousCommands.add('dd');
    this.suspiciousCommands.add('sudo');
    this.suspiciousCommands.add('su');
    this.suspiciousCommands.add('passwd');
    this.suspiciousCommands.add('useradd');
    this.suspiciousCommands.add('userdel');
    this.suspiciousCommands.add('chmod');
    this.suspiciousCommands.add('chown');
    this.suspiciousCommands.add('mount');
    this.suspiciousCommands.add('umount');
    this.suspiciousCommands.add('iptables');
    this.suspiciousCommands.add('systemctl');
    this.suspiciousCommands.add('service');
    this.suspiciousCommands.add('crontab');
    this.suspiciousCommands.add('nc');
    this.suspiciousCommands.add('netcat');
    this.suspiciousCommands.add('ncat');
    this.suspiciousCommands.add('socat');

    // Blocked domains
    this.blockedDomains.add('malware.com');
    this.blockedDomains.add('phishing.com');
    this.blockedDomains.add('suspicious.net');
  }

  private detectSuspiciousImports(code: string, language: string): SecurityViolation[] {
    const violations: SecurityViolation[] = [];
    const suspiciousModules: { [key: string]: string[] } = {
      python: ['subprocess', 'os', 'sys', 'ctypes', 'pickle', 'marshal', 'imp', 'importlib'],
      javascript: ['child_process', 'fs', 'os', 'cluster', 'dgram', 'net', 'tls', 'crypto'],
      typescript: ['child_process', 'fs', 'os', 'cluster', 'dgram', 'net', 'tls', 'crypto'],
      java: ['java.lang.Runtime', 'java.lang.ProcessBuilder', 'java.io.File', 'java.net.Socket'],
    };

    const modules = suspiciousModules[language.toLowerCase()] || [];
    
    for (const module of modules) {
      const importPatterns = [
        new RegExp(`import\\s+${module}`, 'gi'),
        new RegExp(`from\\s+${module}\\s+import`, 'gi'),
        new RegExp(`require\\s*\\(\\s*['"\`]${module}['"\`]\\s*\\)`, 'gi'),
        new RegExp(`import\\s+.*\\s+from\\s+['"\`]${module}['"\`]`, 'gi'),
      ];

      for (const pattern of importPatterns) {
        if (pattern.test(code)) {
          violations.push({
            type: 'code',
            severity: 'medium',
            message: `Suspicious module import detected: ${module}`,
            details: { module, language }
          });
        }
      }
    }

    return violations;
  }

  private detectHardcodedSecrets(code: string): SecurityViolation[] {
    const violations: SecurityViolation[] = [];
    
    const secretPatterns = [
      { pattern: /password\s*=\s*["'][^"']+["']/gi, type: 'password' },
      { pattern: /api[_-]?key\s*=\s*["'][^"']+["']/gi, type: 'api_key' },
      { pattern: /secret[_-]?key\s*=\s*["'][^"']+["']/gi, type: 'secret_key' },
      { pattern: /access[_-]?token\s*=\s*["'][^"']+["']/gi, type: 'access_token' },
      { pattern: /private[_-]?key\s*=\s*["'][^"']+["']/gi, type: 'private_key' },
      { pattern: /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----/gi, type: 'private_key_pem' },
      { pattern: /sk-[a-zA-Z0-9]{48}/gi, type: 'openai_key' },
      { pattern: /xoxb-[0-9]{11}-[0-9]{11}-[a-zA-Z0-9]{24}/gi, type: 'slack_token' },
      { pattern: /ghp_[a-zA-Z0-9]{36}/gi, type: 'github_token' },
    ];

    for (const { pattern, type } of secretPatterns) {
      const matches = code.match(pattern);
      if (matches) {
        violations.push({
          type: 'code',
          severity: 'high',
          message: `Hardcoded secret detected: ${type}`,
          details: { secretType: type, matchCount: matches.length }
        });
      }
    }

    return violations;
  }

  private detectNetworkOperations(code: string, language: string): SecurityViolation[] {
    const violations: SecurityViolation[] = [];
    
    const networkPatterns: { [key: string]: RegExp[] } = {
      python: [
        /urllib\.request/gi,
        /requests\./gi,
        /socket\./gi,
        /http\.client/gi,
        /ftplib\./gi,
        /smtplib\./gi,
        /telnetlib\./gi,
      ],
      javascript: [
        /fetch\s*\(/gi,
        /XMLHttpRequest/gi,
        /axios\./gi,
        /http\./gi,
        /https\./gi,
        /net\./gi,
        /dgram\./gi,
      ],
      java: [
        /java\.net\.URL/gi,
        /java\.net\.URLConnection/gi,
        /java\.net\.HttpURLConnection/gi,
        /java\.net\.Socket/gi,
        /java\.net\.ServerSocket/gi,
      ],
    };

    const patterns = networkPatterns[language.toLowerCase()] || [];
    
    for (const pattern of patterns) {
      if (pattern.test(code)) {
        violations.push({
          type: 'network',
          severity: 'medium',
          message: `Network operation detected: ${pattern.source}`,
          details: { pattern: pattern.source, language }
        });
      }
    }

    return violations;
  }

  private detectFileSystemOperations(code: string, language: string): SecurityViolation[] {
    const violations: SecurityViolation[] = [];
    
    const filePatterns: { [key: string]: RegExp[] } = {
      python: [
        /open\s*\(/gi,
        /file\s*\(/gi,
        /os\.path\./gi,
        /pathlib\./gi,
        /shutil\./gi,
        /tempfile\./gi,
      ],
      javascript: [
        /fs\./gi,
        /path\./gi,
        /require\s*\(\s*['"`]fs['"`]\s*\)/gi,
        /require\s*\(\s*['"`]path['"`]\s*\)/gi,
      ],
      java: [
        /java\.io\.File/gi,
        /java\.io\.FileInputStream/gi,
        /java\.io\.FileOutputStream/gi,
        /java\.nio\.file\./gi,
        /Files\./gi,
        /Paths\./gi,
      ],
    };

    const patterns = filePatterns[language.toLowerCase()] || [];
    
    for (const pattern of patterns) {
      if (pattern.test(code)) {
        violations.push({
          type: 'file',
          severity: 'medium',
          message: `File system operation detected: ${pattern.source}`,
          details: { pattern: pattern.source, language }
        });
      }
    }

    return violations;
  }

  private detectSystemCommands(code: string, language: string): SecurityViolation[] {
    const violations: SecurityViolation[] = [];
    
    const commandPatterns: { [key: string]: RegExp[] } = {
      python: [
        /subprocess\./gi,
        /os\.system/gi,
        /os\.popen/gi,
        /os\.spawn/gi,
        /os\.exec/gi,
        /commands\./gi,
      ],
      javascript: [
        /child_process\./gi,
        /exec\s*\(/gi,
        /spawn\s*\(/gi,
        /execSync\s*\(/gi,
        /spawnSync\s*\(/gi,
      ],
      java: [
        /Runtime\.getRuntime\(\)\.exec/gi,
        /ProcessBuilder/gi,
      ],
    };

    const patterns = commandPatterns[language.toLowerCase()] || [];
    
    for (const pattern of patterns) {
      if (pattern.test(code)) {
        violations.push({
          type: 'command',
          severity: 'high',
          message: `System command execution detected: ${pattern.source}`,
          details: { pattern: pattern.source, language }
        });
      }
    }

    return violations;
  }

  private sanitizeString(input: string): string {
    // Remove potentially dangerous characters
    return input
      .replace(/[<>'"&]/g, '') // HTML/XML characters
      .replace(/[;|&`$(){}[\]]/g, '') // Shell metacharacters
      .replace(/\x00/g, '') // Null bytes
      .trim();
  }
}