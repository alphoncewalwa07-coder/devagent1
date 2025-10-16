import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { logger } from '@devagent/shared';

export interface TwoFactorSetup {
  secret: string;
  qrCodeUrl: string;
  backupCodes: string[];
}

export class TwoFactorService {
  private serviceName = 'DevAgent';

  generateSecret(userEmail: string): TwoFactorSetup {
    // Generate secret
    const secret = speakeasy.generateSecret({
      name: userEmail,
      issuer: this.serviceName,
      length: 32
    });

    // Generate backup codes
    const backupCodes = this.generateBackupCodes();

    return {
      secret: secret.base32,
      qrCodeUrl: secret.otpauth_url!,
      backupCodes
    };
  }

  async generateQRCode(secret: string, userEmail: string): Promise<string> {
    const otpauthUrl = speakeasy.otpauthURL({
      secret,
      label: userEmail,
      issuer: this.serviceName,
      encoding: 'base32'
    });

    try {
      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);
      return qrCodeDataUrl;
    } catch (error) {
      logger.error('Failed to generate QR code', error);
      throw new Error('Failed to generate QR code');
    }
  }

  verifyToken(secret: string, token: string): boolean {
    try {
      return speakeasy.totp.verify({
        secret,
        encoding: 'base32',
        token,
        window: 2 // Allow 2 time steps (60 seconds) of tolerance
      });
    } catch (error) {
      logger.error('Failed to verify 2FA token', error);
      return false;
    }
  }

  verifyBackupCode(backupCodes: string[], code: string): boolean {
    return backupCodes.includes(code);
  }

  removeUsedBackupCode(backupCodes: string[], usedCode: string): string[] {
    return backupCodes.filter(code => code !== usedCode);
  }

  private generateBackupCodes(count: number = 10): string[] {
    const codes: string[] = [];
    
    for (let i = 0; i < count; i++) {
      // Generate 8-character alphanumeric code
      const code = Math.random().toString(36).substring(2, 10).toUpperCase();
      codes.push(code);
    }
    
    return codes;
  }

  regenerateBackupCodes(): string[] {
    return this.generateBackupCodes();
  }

  validateSetupToken(secret: string, token: string): boolean {
    // For setup validation, we're more strict - only current time window
    try {
      return speakeasy.totp.verify({
        secret,
        encoding: 'base32',
        token,
        window: 1 // Only allow current time step for setup
      });
    } catch (error) {
      logger.error('Failed to validate setup token', error);
      return false;
    }
  }

  getCurrentToken(secret: string): string {
    return speakeasy.totp({
      secret,
      encoding: 'base32'
    });
  }

  getTimeRemaining(): number {
    // Get remaining time in current 30-second window
    const now = Math.floor(Date.now() / 1000);
    const timeStep = 30;
    return timeStep - (now % timeStep);
  }

  formatBackupCodes(codes: string[]): string[] {
    // Format backup codes with dashes for better readability
    return codes.map(code => {
      return code.match(/.{1,4}/g)?.join('-') || code;
    });
  }

  isValidBackupCodeFormat(code: string): boolean {
    // Remove dashes and check if it's 8 alphanumeric characters
    const cleanCode = code.replace(/-/g, '');
    return /^[A-Z0-9]{8}$/.test(cleanCode);
  }

  cleanBackupCode(code: string): string {
    // Remove dashes and convert to uppercase
    return code.replace(/-/g, '').toUpperCase();
  }
}