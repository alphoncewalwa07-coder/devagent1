import jwt from 'jsonwebtoken';
import { JwtPayload, UserRole } from '../types';

export class JwtService {
  private secret: string;
  private expiresIn: string;

  constructor(secret: string, expiresIn: string = '24h') {
    this.secret = secret;
    this.expiresIn = expiresIn;
  }

  generateToken(payload: Omit<JwtPayload, 'iat' | 'exp'>): string {
    return jwt.sign(payload, this.secret, { expiresIn: this.expiresIn });
  }

  verifyToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, this.secret) as JwtPayload;
    } catch (error) {
      throw new Error('Invalid token');
    }
  }

  decodeToken(token: string): JwtPayload | null {
    try {
      return jwt.decode(token) as JwtPayload;
    } catch (error) {
      return null;
    }
  }

  isTokenExpired(token: string): boolean {
    const decoded = this.decodeToken(token);
    if (!decoded) return true;
    
    const currentTime = Math.floor(Date.now() / 1000);
    return decoded.exp < currentTime;
  }

  refreshToken(token: string): string {
    const decoded = this.verifyToken(token);
    const newPayload = {
      userId: decoded.userId,
      tenantId: decoded.tenantId,
      role: decoded.role
    };
    return this.generateToken(newPayload);
  }
}

export const createJwtService = (secret: string, expiresIn?: string) => {
  return new JwtService(secret, expiresIn);
};