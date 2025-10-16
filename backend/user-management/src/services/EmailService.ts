import nodemailer from 'nodemailer';
import { logger } from '@devagent/shared';
import { config } from '../config';

export class EmailService {
  private transporter: nodemailer.Transporter;

  constructor() {
    this.transporter = nodemailer.createTransporter({
      host: config.email.host,
      port: config.email.port,
      secure: config.email.secure,
      auth: config.email.user && config.email.password ? {
        user: config.email.user,
        pass: config.email.password
      } : undefined
    });
  }

  async sendVerificationEmail(email: string, username: string, token: string): Promise<void> {
    const verificationUrl = `${config.urls.frontend}/verify-email?token=${token}`;
    
    const mailOptions = {
      from: config.email.from,
      to: email,
      subject: 'Verify Your DevAgent Account',
      html: this.getVerificationEmailTemplate(username, verificationUrl)
    };

    try {
      await this.transporter.sendMail(mailOptions);
      logger.info('Verification email sent', { email, username });
    } catch (error) {
      logger.error('Failed to send verification email', { email, error });
      throw error;
    }
  }

  async sendPasswordResetEmail(email: string, username: string, token: string): Promise<void> {
    const resetUrl = `${config.urls.frontend}/reset-password?token=${token}`;
    
    const mailOptions = {
      from: config.email.from,
      to: email,
      subject: 'Reset Your DevAgent Password',
      html: this.getPasswordResetEmailTemplate(username, resetUrl)
    };

    try {
      await this.transporter.sendMail(mailOptions);
      logger.info('Password reset email sent', { email, username });
    } catch (error) {
      logger.error('Failed to send password reset email', { email, error });
      throw error;
    }
  }

  async sendWelcomeEmail(email: string, username: string, tenantName?: string): Promise<void> {
    const mailOptions = {
      from: config.email.from,
      to: email,
      subject: 'Welcome to DevAgent!',
      html: this.getWelcomeEmailTemplate(username, tenantName)
    };

    try {
      await this.transporter.sendMail(mailOptions);
      logger.info('Welcome email sent', { email, username });
    } catch (error) {
      logger.error('Failed to send welcome email', { email, error });
      throw error;
    }
  }

  async sendTenantInvitationEmail(
    email: string, 
    inviterName: string, 
    tenantName: string, 
    invitationToken: string
  ): Promise<void> {
    const invitationUrl = `${config.urls.frontend}/accept-invitation?token=${invitationToken}`;
    
    const mailOptions = {
      from: config.email.from,
      to: email,
      subject: `You're invited to join ${tenantName} on DevAgent`,
      html: this.getTenantInvitationEmailTemplate(inviterName, tenantName, invitationUrl)
    };

    try {
      await this.transporter.sendMail(mailOptions);
      logger.info('Tenant invitation email sent', { email, tenantName });
    } catch (error) {
      logger.error('Failed to send tenant invitation email', { email, error });
      throw error;
    }
  }

  async sendSecurityAlertEmail(email: string, username: string, alertType: string, details: any): Promise<void> {
    const mailOptions = {
      from: config.email.from,
      to: email,
      subject: 'DevAgent Security Alert',
      html: this.getSecurityAlertEmailTemplate(username, alertType, details)
    };

    try {
      await this.transporter.sendMail(mailOptions);
      logger.info('Security alert email sent', { email, alertType });
    } catch (error) {
      logger.error('Failed to send security alert email', { email, error });
      throw error;
    }
  }

  private getVerificationEmailTemplate(username: string, verificationUrl: string): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Verify Your DevAgent Account</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #2563eb; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .button { display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to DevAgent!</h1>
          </div>
          <div class="content">
            <h2>Hi ${username},</h2>
            <p>Thank you for signing up for DevAgent! To complete your registration, please verify your email address by clicking the button below:</p>
            <a href="${verificationUrl}" class="button">Verify Email Address</a>
            <p>If the button doesn't work, you can also copy and paste this link into your browser:</p>
            <p><a href="${verificationUrl}">${verificationUrl}</a></p>
            <p>This verification link will expire in 24 hours.</p>
            <p>If you didn't create an account with DevAgent, please ignore this email.</p>
          </div>
          <div class="footer">
            <p>&copy; 2024 DevAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getPasswordResetEmailTemplate(username: string, resetUrl: string): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Reset Your DevAgent Password</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #dc2626; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .button { display: inline-block; background: #dc2626; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Password Reset Request</h1>
          </div>
          <div class="content">
            <h2>Hi ${username},</h2>
            <p>We received a request to reset your DevAgent password. Click the button below to create a new password:</p>
            <a href="${resetUrl}" class="button">Reset Password</a>
            <p>If the button doesn't work, you can also copy and paste this link into your browser:</p>
            <p><a href="${resetUrl}">${resetUrl}</a></p>
            <p>This password reset link will expire in 1 hour.</p>
            <p>If you didn't request a password reset, please ignore this email. Your password will remain unchanged.</p>
          </div>
          <div class="footer">
            <p>&copy; 2024 DevAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getWelcomeEmailTemplate(username: string, tenantName?: string): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Welcome to DevAgent!</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #059669; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .button { display: inline-block; background: #059669; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to DevAgent!</h1>
          </div>
          <div class="content">
            <h2>Hi ${username},</h2>
            <p>Your email has been verified and your DevAgent account is now active!</p>
            ${tenantName ? `<p>You're now part of the <strong>${tenantName}</strong> organization.</p>` : ''}
            <p>DevAgent is an AI-powered development platform that helps you build software applications faster and more efficiently.</p>
            <h3>What you can do with DevAgent:</h3>
            <ul>
              <li>Create and manage development projects</li>
              <li>Use AI agents to assist with coding tasks</li>
              <li>Execute code in secure sandboxed environments</li>
              <li>Collaborate with your team in real-time</li>
              <li>Deploy applications with ease</li>
            </ul>
            <a href="${config.urls.frontend}/dashboard" class="button">Get Started</a>
            <p>If you have any questions, feel free to reach out to our support team.</p>
          </div>
          <div class="footer">
            <p>&copy; 2024 DevAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getTenantInvitationEmailTemplate(inviterName: string, tenantName: string, invitationUrl: string): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>You're invited to join ${tenantName}</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #7c3aed; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .button { display: inline-block; background: #7c3aed; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>You're Invited!</h1>
          </div>
          <div class="content">
            <h2>Join ${tenantName} on DevAgent</h2>
            <p><strong>${inviterName}</strong> has invited you to join <strong>${tenantName}</strong> on DevAgent.</p>
            <p>DevAgent is an AI-powered development platform that helps teams build software applications faster and more efficiently.</p>
            <a href="${invitationUrl}" class="button">Accept Invitation</a>
            <p>If the button doesn't work, you can also copy and paste this link into your browser:</p>
            <p><a href="${invitationUrl}">${invitationUrl}</a></p>
            <p>This invitation will expire in 7 days.</p>
            <p>If you don't want to join this organization, you can safely ignore this email.</p>
          </div>
          <div class="footer">
            <p>&copy; 2024 DevAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }

  private getSecurityAlertEmailTemplate(username: string, alertType: string, details: any): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>DevAgent Security Alert</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: #dc2626; color: white; padding: 20px; text-align: center; }
          .content { padding: 20px; background: #f9f9f9; }
          .alert { background: #fef2f2; border: 1px solid #fecaca; padding: 15px; border-radius: 4px; margin: 20px 0; }
          .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Security Alert</h1>
          </div>
          <div class="content">
            <h2>Hi ${username},</h2>
            <p>We detected unusual activity on your DevAgent account and wanted to let you know.</p>
            <div class="alert">
              <h3>Alert Type: ${alertType}</h3>
              <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
              ${details.ip ? `<p><strong>IP Address:</strong> ${details.ip}</p>` : ''}
              ${details.userAgent ? `<p><strong>Browser:</strong> ${details.userAgent}</p>` : ''}
              ${details.location ? `<p><strong>Location:</strong> ${details.location}</p>` : ''}
            </div>
            <p>If this was you, you can safely ignore this email. If you don't recognize this activity, please:</p>
            <ul>
              <li>Change your password immediately</li>
              <li>Review your account settings</li>
              <li>Contact our support team if you need assistance</li>
            </ul>
            <p>For your security, we recommend enabling two-factor authentication on your account.</p>
          </div>
          <div class="footer">
            <p>&copy; 2024 DevAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;
  }
}