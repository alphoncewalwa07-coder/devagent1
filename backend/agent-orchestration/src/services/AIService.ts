import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import axios from 'axios';
import { Task } from '../models/Task';
import { Agent } from '../models/Agent';
import { config } from '../config';
import { logger } from '@devagent/shared';

export interface AIProvider {
  name: string;
  executeTask(task: Task, agent: Agent): Promise<any>;
  generateCode(prompt: string, language: string, context?: any): Promise<string>;
  reviewCode(code: string, language: string, guidelines?: string[]): Promise<any>;
  analyzeRequirements(requirements: string): Promise<any>;
  generateTests(code: string, language: string, testFramework?: string): Promise<string>;
}

export class OpenAIProvider implements AIProvider {
  name = 'openai';
  private client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    const systemPrompt = this.buildSystemPrompt(task, agent);
    const userPrompt = this.buildUserPrompt(task);

    try {
      const response = await this.client.chat.completions.create({
        model: agent.configuration.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        max_tokens: agent.configuration.maxTokens,
        temperature: agent.configuration.temperature,
        tools: this.getToolsForTask(task, agent),
        tool_choice: 'auto'
      });

      const result = this.parseResponse(response, task);
      
      logger.info('OpenAI task execution completed', {
        taskId: task.id,
        agentId: agent.id,
        tokensUsed: response.usage?.total_tokens || 0,
        model: agent.configuration.model
      });

      return result;
    } catch (error) {
      logger.error('OpenAI task execution failed', {
        taskId: task.id,
        agentId: agent.id,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async generateCode(prompt: string, language: string, context?: any): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: config.ai.openai.model,
      messages: [
        {
          role: 'system',
          content: `You are an expert ${language} developer. Generate clean, efficient, and well-documented code based on the user's requirements.`
        },
        {
          role: 'user',
          content: `Generate ${language} code for: ${prompt}${context ? `\n\nContext: ${JSON.stringify(context)}` : ''}`
        }
      ],
      max_tokens: config.ai.openai.maxTokens,
      temperature: config.ai.openai.temperature
    });

    return response.choices[0]?.message?.content || '';
  }

  async reviewCode(code: string, language: string, guidelines?: string[]): Promise<any> {
    const guidelinesText = guidelines ? `\nGuidelines to check:\n${guidelines.join('\n')}` : '';
    
    const response = await this.client.chat.completions.create({
      model: config.ai.openai.model,
      messages: [
        {
          role: 'system',
          content: `You are a senior code reviewer. Analyze the provided ${language} code and provide constructive feedback on code quality, best practices, potential bugs, and improvements.${guidelinesText}`
        },
        {
          role: 'user',
          content: `Please review this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
        }
      ],
      max_tokens: config.ai.openai.maxTokens,
      temperature: 0.3
    });

    return this.parseCodeReviewResponse(response.choices[0]?.message?.content || '');
  }

  async analyzeRequirements(requirements: string): Promise<any> {
    const response = await this.client.chat.completions.create({
      model: config.ai.openai.model,
      messages: [
        {
          role: 'system',
          content: 'You are a business analyst. Analyze the provided requirements and break them down into actionable tasks, identify potential issues, and suggest improvements.'
        },
        {
          role: 'user',
          content: `Analyze these requirements:\n\n${requirements}`
        }
      ],
      max_tokens: config.ai.openai.maxTokens,
      temperature: 0.5
    });

    return this.parseRequirementsAnalysis(response.choices[0]?.message?.content || '');
  }

  async generateTests(code: string, language: string, testFramework?: string): Promise<string> {
    const framework = testFramework || this.getDefaultTestFramework(language);
    
    const response = await this.client.chat.completions.create({
      model: config.ai.openai.model,
      messages: [
        {
          role: 'system',
          content: `You are a testing expert. Generate comprehensive unit tests for the provided ${language} code using ${framework}.`
        },
        {
          role: 'user',
          content: `Generate tests for this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
        }
      ],
      max_tokens: config.ai.openai.maxTokens,
      temperature: 0.3
    });

    return response.choices[0]?.message?.content || '';
  }

  private buildSystemPrompt(task: Task, agent: Agent): string {
    let prompt = agent.configuration.systemPrompt;
    
    prompt += `\n\nTask Type: ${task.type}`;
    prompt += `\nTask Priority: ${task.priority}`;
    
    if (task.projectId) {
      prompt += `\nProject Context: This task is part of project ${task.projectId}`;
    }

    if (task.input.requirements && task.input.requirements.length > 0) {
      prompt += `\nRequirements:\n${task.input.requirements.join('\n')}`;
    }

    if (task.input.constraints && task.input.constraints.length > 0) {
      prompt += `\nConstraints:\n${task.input.constraints.join('\n')}`;
    }

    return prompt;
  }

  private buildUserPrompt(task: Task): string {
    let prompt = `Task: ${task.title}\n\n${task.description}\n\n${task.input.prompt}`;

    if (task.input.context) {
      prompt += `\n\nContext:\n${JSON.stringify(task.input.context, null, 2)}`;
    }

    if (task.input.parameters) {
      prompt += `\n\nParameters:\n${JSON.stringify(task.input.parameters, null, 2)}`;
    }

    return prompt;
  }

  private getToolsForTask(task: Task, agent: Agent): any[] {
    const tools = [];

    // Add tools based on task type and agent capabilities
    if (task.type === 'code_generation' || task.type === 'refactoring') {
      tools.push({
        type: 'function',
        function: {
          name: 'generate_code',
          description: 'Generate code based on requirements',
          parameters: {
            type: 'object',
            properties: {
              language: { type: 'string' },
              code: { type: 'string' },
              explanation: { type: 'string' }
            },
            required: ['language', 'code']
          }
        }
      });
    }

    if (task.type === 'testing') {
      tools.push({
        type: 'function',
        function: {
          name: 'generate_tests',
          description: 'Generate test cases and test code',
          parameters: {
            type: 'object',
            properties: {
              testFramework: { type: 'string' },
              testCases: { type: 'array', items: { type: 'object' } },
              testCode: { type: 'string' }
            },
            required: ['testCases']
          }
        }
      });
    }

    return tools;
  }

  private parseResponse(response: any, task: Task): any {
    const message = response.choices[0]?.message;
    
    if (message?.tool_calls && message.tool_calls.length > 0) {
      // Handle tool calls
      const toolResults = message.tool_calls.map((toolCall: any) => {
        try {
          return {
            toolName: toolCall.function.name,
            arguments: JSON.parse(toolCall.function.arguments),
            id: toolCall.id
          };
        } catch (error) {
          return {
            toolName: toolCall.function.name,
            arguments: toolCall.function.arguments,
            id: toolCall.id,
            error: 'Failed to parse arguments'
          };
        }
      });

      return {
        type: 'tool_response',
        content: message.content,
        toolCalls: toolResults,
        usage: response.usage
      };
    }

    return {
      type: 'text_response',
      content: message?.content || '',
      usage: response.usage
    };
  }

  private parseCodeReviewResponse(content: string): any {
    // Parse structured code review response
    const sections = {
      summary: '',
      issues: [],
      suggestions: [],
      score: 0
    };

    // This would be implemented to parse the AI response into structured data
    return {
      ...sections,
      rawContent: content
    };
  }

  private parseRequirementsAnalysis(content: string): any {
    // Parse structured requirements analysis
    return {
      tasks: [],
      risks: [],
      assumptions: [],
      recommendations: [],
      rawContent: content
    };
  }

  private getDefaultTestFramework(language: string): string {
    const frameworks: Record<string, string> = {
      javascript: 'Jest',
      typescript: 'Jest',
      python: 'pytest',
      java: 'JUnit',
      csharp: 'NUnit',
      go: 'testing',
      rust: 'cargo test'
    };

    return frameworks[language.toLowerCase()] || 'Jest';
  }
}

export class AnthropicProvider implements AIProvider {
  name = 'anthropic';
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    const systemPrompt = this.buildSystemPrompt(task, agent);
    const userPrompt = this.buildUserPrompt(task);

    try {
      const response = await this.client.messages.create({
        model: agent.configuration.model,
        max_tokens: agent.configuration.maxTokens,
        temperature: agent.configuration.temperature,
        system: systemPrompt,
        messages: [
          { role: 'user', content: userPrompt }
        ]
      });

      const result = this.parseResponse(response, task);
      
      logger.info('Anthropic task execution completed', {
        taskId: task.id,
        agentId: agent.id,
        tokensUsed: response.usage.input_tokens + response.usage.output_tokens,
        model: agent.configuration.model
      });

      return result;
    } catch (error) {
      logger.error('Anthropic task execution failed', {
        taskId: task.id,
        agentId: agent.id,
        error: (error as Error).message
      });
      throw error;
    }
  }

  async generateCode(prompt: string, language: string, context?: any): Promise<string> {
    const response = await this.client.messages.create({
      model: config.ai.anthropic.model,
      max_tokens: config.ai.anthropic.maxTokens,
      temperature: config.ai.anthropic.temperature,
      system: `You are an expert ${language} developer. Generate clean, efficient, and well-documented code based on the user's requirements.`,
      messages: [
        {
          role: 'user',
          content: `Generate ${language} code for: ${prompt}${context ? `\n\nContext: ${JSON.stringify(context)}` : ''}`
        }
      ]
    });

    return response.content[0]?.type === 'text' ? response.content[0].text : '';
  }

  async reviewCode(code: string, language: string, guidelines?: string[]): Promise<any> {
    const guidelinesText = guidelines ? `\nGuidelines to check:\n${guidelines.join('\n')}` : '';
    
    const response = await this.client.messages.create({
      model: config.ai.anthropic.model,
      max_tokens: config.ai.anthropic.maxTokens,
      temperature: 0.3,
      system: `You are a senior code reviewer. Analyze the provided ${language} code and provide constructive feedback on code quality, best practices, potential bugs, and improvements.${guidelinesText}`,
      messages: [
        {
          role: 'user',
          content: `Please review this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
        }
      ]
    });

    const content = response.content[0]?.type === 'text' ? response.content[0].text : '';
    return this.parseCodeReviewResponse(content);
  }

  async analyzeRequirements(requirements: string): Promise<any> {
    const response = await this.client.messages.create({
      model: config.ai.anthropic.model,
      max_tokens: config.ai.anthropic.maxTokens,
      temperature: 0.5,
      system: 'You are a business analyst. Analyze the provided requirements and break them down into actionable tasks, identify potential issues, and suggest improvements.',
      messages: [
        {
          role: 'user',
          content: `Analyze these requirements:\n\n${requirements}`
        }
      ]
    });

    const content = response.content[0]?.type === 'text' ? response.content[0].text : '';
    return this.parseRequirementsAnalysis(content);
  }

  async generateTests(code: string, language: string, testFramework?: string): Promise<string> {
    const framework = testFramework || this.getDefaultTestFramework(language);
    
    const response = await this.client.messages.create({
      model: config.ai.anthropic.model,
      max_tokens: config.ai.anthropic.maxTokens,
      temperature: 0.3,
      system: `You are a testing expert. Generate comprehensive unit tests for the provided ${language} code using ${framework}.`,
      messages: [
        {
          role: 'user',
          content: `Generate tests for this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
        }
      ]
    });

    return response.content[0]?.type === 'text' ? response.content[0].text : '';
  }

  private buildSystemPrompt(task: Task, agent: Agent): string {
    // Similar to OpenAI implementation
    let prompt = agent.configuration.systemPrompt;
    
    prompt += `\n\nTask Type: ${task.type}`;
    prompt += `\nTask Priority: ${task.priority}`;
    
    if (task.projectId) {
      prompt += `\nProject Context: This task is part of project ${task.projectId}`;
    }

    if (task.input.requirements && task.input.requirements.length > 0) {
      prompt += `\nRequirements:\n${task.input.requirements.join('\n')}`;
    }

    if (task.input.constraints && task.input.constraints.length > 0) {
      prompt += `\nConstraints:\n${task.input.constraints.join('\n')}`;
    }

    return prompt;
  }

  private buildUserPrompt(task: Task): string {
    // Similar to OpenAI implementation
    let prompt = `Task: ${task.title}\n\n${task.description}\n\n${task.input.prompt}`;

    if (task.input.context) {
      prompt += `\n\nContext:\n${JSON.stringify(task.input.context, null, 2)}`;
    }

    if (task.input.parameters) {
      prompt += `\n\nParameters:\n${JSON.stringify(task.input.parameters, null, 2)}`;
    }

    return prompt;
  }

  private parseResponse(response: any, task: Task): any {
    const content = response.content[0]?.type === 'text' ? response.content[0].text : '';
    
    return {
      type: 'text_response',
      content,
      usage: response.usage
    };
  }

  private parseCodeReviewResponse(content: string): any {
    // Similar parsing logic as OpenAI
    return {
      summary: '',
      issues: [],
      suggestions: [],
      score: 0,
      rawContent: content
    };
  }

  private parseRequirementsAnalysis(content: string): any {
    // Similar parsing logic as OpenAI
    return {
      tasks: [],
      risks: [],
      assumptions: [],
      recommendations: [],
      rawContent: content
    };
  }

  private getDefaultTestFramework(language: string): string {
    const frameworks: Record<string, string> = {
      javascript: 'Jest',
      typescript: 'Jest',
      python: 'pytest',
      java: 'JUnit',
      csharp: 'NUnit',
      go: 'testing',
      rust: 'cargo test'
    };

    return frameworks[language.toLowerCase()] || 'Jest';
  }
}

export class GLMProvider implements AIProvider {
  name = 'glm';
  private apiKey: string;
  private baseURL: string;

  constructor(apiKey: string, baseURL: string) {
    this.apiKey = apiKey;
    this.baseURL = baseURL;
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    const systemPrompt = this.buildSystemPrompt(task, agent);
    const userPrompt = this.buildUserPrompt(task);

    try {
      const response = await axios.post(
        `${this.baseURL}/chat/completions`,
        {
          model: agent.configuration.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          max_tokens: agent.configuration.maxTokens,
          temperature: agent.configuration.temperature,
          stream: false
        },
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
          }
        }
      );

      const result = this.parseResponse(response.data, task);
      
      logger.info('GLM task execution completed', {
        taskId: task.id,
        agentId: agent.id,
        tokensUsed: response.data.usage?.total_tokens || 0,
        model: agent.configuration.model
      });

      return result;
    } catch (error: any) {
      logger.error('GLM task execution failed', {
        taskId: task.id,
        agentId: agent.id,
        error: error.response?.data || error.message
      });
      throw error;
    }
  }

  async generateCode(prompt: string, language: string, context?: any): Promise<string> {
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model: config.ai.glm.model,
        messages: [
          {
            role: 'system',
            content: `You are an expert ${language} developer. Generate clean, efficient, and well-documented code based on the user's requirements.`
          },
          {
            role: 'user',
            content: `Generate ${language} code for: ${prompt}${context ? `\n\nContext: ${JSON.stringify(context)}` : ''}`
          }
        ],
        max_tokens: config.ai.glm.maxTokens,
        temperature: config.ai.glm.temperature
      },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return response.data.choices[0]?.message?.content || '';
  }

  async reviewCode(code: string, language: string, guidelines?: string[]): Promise<any> {
    const guidelinesText = guidelines ? `\nGuidelines to check:\n${guidelines.join('\n')}` : '';
    
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model: config.ai.glm.model,
        messages: [
          {
            role: 'system',
            content: `You are a senior code reviewer. Analyze the provided ${language} code and provide constructive feedback on code quality, best practices, potential bugs, and improvements.${guidelinesText}`
          },
          {
            role: 'user',
            content: `Please review this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
          }
        ],
        max_tokens: config.ai.glm.maxTokens,
        temperature: 0.3
      },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return this.parseCodeReviewResponse(response.data.choices[0]?.message?.content || '');
  }

  async analyzeRequirements(requirements: string): Promise<any> {
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model: config.ai.glm.model,
        messages: [
          {
            role: 'system',
            content: 'You are a business analyst. Analyze the provided requirements and break them down into actionable tasks, identify potential issues, and suggest improvements.'
          },
          {
            role: 'user',
            content: `Analyze these requirements:\n\n${requirements}`
          }
        ],
        max_tokens: config.ai.glm.maxTokens,
        temperature: 0.5
      },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return this.parseRequirementsAnalysis(response.data.choices[0]?.message?.content || '');
  }

  async generateTests(code: string, language: string, testFramework?: string): Promise<string> {
    const framework = testFramework || this.getDefaultTestFramework(language);
    
    const response = await axios.post(
      `${this.baseURL}/chat/completions`,
      {
        model: config.ai.glm.model,
        messages: [
          {
            role: 'system',
            content: `You are a testing expert. Generate comprehensive unit tests for the provided ${language} code using ${framework}.`
          },
          {
            role: 'user',
            content: `Generate tests for this ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``
          }
        ],
        max_tokens: config.ai.glm.maxTokens,
        temperature: 0.3
      },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return response.data.choices[0]?.message?.content || '';
  }

  private buildSystemPrompt(task: Task, agent: Agent): string {
    let prompt = agent.configuration.systemPrompt;
    
    prompt += `\n\nTask Type: ${task.type}`;
    prompt += `\nTask Priority: ${task.priority}`;
    
    if (task.projectId) {
      prompt += `\nProject Context: This task is part of project ${task.projectId}`;
    }

    if (task.input.requirements && task.input.requirements.length > 0) {
      prompt += `\nRequirements:\n${task.input.requirements.join('\n')}`;
    }

    if (task.input.constraints && task.input.constraints.length > 0) {
      prompt += `\nConstraints:\n${task.input.constraints.join('\n')}`;
    }

    return prompt;
  }

  private buildUserPrompt(task: Task): string {
    let prompt = `Task: ${task.title}\n\n${task.description}\n\n${task.input.prompt}`;

    if (task.input.context) {
      prompt += `\n\nContext:\n${JSON.stringify(task.input.context, null, 2)}`;
    }

    if (task.input.parameters) {
      prompt += `\n\nParameters:\n${JSON.stringify(task.input.parameters, null, 2)}`;
    }

    return prompt;
  }

  private parseResponse(response: any, task: Task): any {
    const message = response.choices[0]?.message;
    
    return {
      type: 'text_response',
      content: message?.content || '',
      usage: response.usage
    };
  }

  private parseCodeReviewResponse(content: string): any {
    return {
      summary: '',
      issues: [],
      suggestions: [],
      score: 0,
      rawContent: content
    };
  }

  private parseRequirementsAnalysis(content: string): any {
    return {
      tasks: [],
      risks: [],
      assumptions: [],
      recommendations: [],
      rawContent: content
    };
  }

  private getDefaultTestFramework(language: string): string {
    const frameworks: Record<string, string> = {
      javascript: 'Jest',
      typescript: 'Jest',
      python: 'pytest',
      java: 'JUnit',
      csharp: 'NUnit',
      go: 'testing',
      rust: 'cargo test'
    };

    return frameworks[language.toLowerCase()] || 'Jest';
  }
}

export class GeminiProvider implements AIProvider {
  name = 'gemini';
  private client: GoogleGenerativeAI;
  private model: any;

  constructor(apiKey: string) {
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    const systemPrompt = this.buildSystemPrompt(task, agent);
    const userPrompt = this.buildUserPrompt(task);

    try {
      this.model = this.client.getGenerativeModel({ 
        model: agent.configuration.model,
        generationConfig: {
          maxOutputTokens: agent.configuration.maxTokens,
          temperature: agent.configuration.temperature,
        }
      });

      const prompt = `${systemPrompt}\n\n${userPrompt}`;
      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      const text = response.text();

      const parsedResult = this.parseResponse({ text, usage: response.usageMetadata }, task);
      
      logger.info('Gemini task execution completed', {
        taskId: task.id,
        agentId: agent.id,
        tokensUsed: response.usageMetadata?.totalTokenCount || 0,
        model: agent.configuration.model
      });

      return parsedResult;
    } catch (error: any) {
      logger.error('Gemini task execution failed', {
        taskId: task.id,
        agentId: agent.id,
        error: error.message
      });
      throw error;
    }
  }

  async generateCode(prompt: string, language: string, context?: any): Promise<string> {
    this.model = this.client.getGenerativeModel({ 
      model: config.ai.gemini.model,
      generationConfig: {
        maxOutputTokens: config.ai.gemini.maxTokens,
        temperature: config.ai.gemini.temperature,
      }
    });

    const fullPrompt = `You are an expert ${language} developer. Generate clean, efficient, and well-documented code based on the user's requirements.

Generate ${language} code for: ${prompt}${context ? `\n\nContext: ${JSON.stringify(context)}` : ''}`;

    const result = await this.model.generateContent(fullPrompt);
    const response = await result.response;
    return response.text();
  }

  async reviewCode(code: string, language: string, guidelines?: string[]): Promise<any> {
    const guidelinesText = guidelines ? `\nGuidelines to check:\n${guidelines.join('\n')}` : '';
    
    this.model = this.client.getGenerativeModel({ 
      model: config.ai.gemini.model,
      generationConfig: {
        maxOutputTokens: config.ai.gemini.maxTokens,
        temperature: 0.3,
      }
    });

    const prompt = `You are a senior code reviewer. Analyze the provided ${language} code and provide constructive feedback on code quality, best practices, potential bugs, and improvements.${guidelinesText}

Please review this ${language} code:

\`\`\`${language}
${code}
\`\`\``;

    const result = await this.model.generateContent(prompt);
    const response = await result.response;
    const content = response.text();

    return this.parseCodeReviewResponse(content);
  }

  async analyzeRequirements(requirements: string): Promise<any> {
    this.model = this.client.getGenerativeModel({ 
      model: config.ai.gemini.model,
      generationConfig: {
        maxOutputTokens: config.ai.gemini.maxTokens,
        temperature: 0.5,
      }
    });

    const prompt = `You are a business analyst. Analyze the provided requirements and break them down into actionable tasks, identify potential issues, and suggest improvements.

Analyze these requirements:

${requirements}`;

    const result = await this.model.generateContent(prompt);
    const response = await result.response;
    const content = response.text();

    return this.parseRequirementsAnalysis(content);
  }

  async generateTests(code: string, language: string, testFramework?: string): Promise<string> {
    const framework = testFramework || this.getDefaultTestFramework(language);
    
    this.model = this.client.getGenerativeModel({ 
      model: config.ai.gemini.model,
      generationConfig: {
        maxOutputTokens: config.ai.gemini.maxTokens,
        temperature: 0.3,
      }
    });

    const prompt = `You are a testing expert. Generate comprehensive unit tests for the provided ${language} code using ${framework}.

Generate tests for this ${language} code:

\`\`\`${language}
${code}
\`\`\``;

    const result = await this.model.generateContent(prompt);
    const response = await result.response;
    return response.text();
  }

  private buildSystemPrompt(task: Task, agent: Agent): string {
    let prompt = agent.configuration.systemPrompt;
    
    prompt += `\n\nTask Type: ${task.type}`;
    prompt += `\nTask Priority: ${task.priority}`;
    
    if (task.projectId) {
      prompt += `\nProject Context: This task is part of project ${task.projectId}`;
    }

    if (task.input.requirements && task.input.requirements.length > 0) {
      prompt += `\nRequirements:\n${task.input.requirements.join('\n')}`;
    }

    if (task.input.constraints && task.input.constraints.length > 0) {
      prompt += `\nConstraints:\n${task.input.constraints.join('\n')}`;
    }

    return prompt;
  }

  private buildUserPrompt(task: Task): string {
    let prompt = `Task: ${task.title}\n\n${task.description}\n\n${task.input.prompt}`;

    if (task.input.context) {
      prompt += `\n\nContext:\n${JSON.stringify(task.input.context, null, 2)}`;
    }

    if (task.input.parameters) {
      prompt += `\n\nParameters:\n${JSON.stringify(task.input.parameters, null, 2)}`;
    }

    return prompt;
  }

  private parseResponse(response: any, task: Task): any {
    return {
      type: 'text_response',
      content: response.text || '',
      usage: response.usage
    };
  }

  private parseCodeReviewResponse(content: string): any {
    return {
      summary: '',
      issues: [],
      suggestions: [],
      score: 0,
      rawContent: content
    };
  }

  private parseRequirementsAnalysis(content: string): any {
    return {
      tasks: [],
      risks: [],
      assumptions: [],
      recommendations: [],
      rawContent: content
    };
  }

  private getDefaultTestFramework(language: string): string {
    const frameworks: Record<string, string> = {
      javascript: 'Jest',
      typescript: 'Jest',
      python: 'pytest',
      java: 'JUnit',
      csharp: 'NUnit',
      go: 'testing',
      rust: 'cargo test'
    };

    return frameworks[language.toLowerCase()] || 'Jest';
  }
}

export class AIService {
  private providers: Map<string, AIProvider> = new Map();
  private defaultProvider: string;

  constructor() {
    this.defaultProvider = config.ai.defaultProvider;
    this.initializeProviders();
  }

  private initializeProviders(): void {
    // Initialize GLM provider (primary)
    if (config.ai.glm.apiKey) {
      this.providers.set('glm', new GLMProvider(config.ai.glm.apiKey, config.ai.glm.baseURL));
    }

    // Initialize Gemini provider (primary)
    if (config.ai.gemini.apiKey) {
      this.providers.set('gemini', new GeminiProvider(config.ai.gemini.apiKey));
    }

    // Initialize OpenAI provider (for future use)
    if (config.ai.openai.apiKey) {
      this.providers.set('openai', new OpenAIProvider(config.ai.openai.apiKey));
    }

    // Initialize Anthropic provider (for future use)
    if (config.ai.anthropic.apiKey) {
      this.providers.set('anthropic', new AnthropicProvider(config.ai.anthropic.apiKey));
    }

    logger.info('AI providers initialized', {
      providers: Array.from(this.providers.keys()),
      defaultProvider: this.defaultProvider,
      primaryProviders: ['glm', 'gemini']
    });
  }

  async executeTask(task: Task, agent: Agent): Promise<any> {
    const providerName = agent.configuration.aiProvider || this.defaultProvider;
    const provider = this.providers.get(providerName);

    if (!provider) {
      throw new Error(`AI provider not available: ${providerName}`);
    }

    return provider.executeTask(task, agent);
  }

  async generateCode(prompt: string, language: string, context?: any, providerName?: string): Promise<string> {
    const provider = this.providers.get(providerName || this.defaultProvider);
    
    if (!provider) {
      throw new Error(`AI provider not available: ${providerName || this.defaultProvider}`);
    }

    return provider.generateCode(prompt, language, context);
  }

  async reviewCode(code: string, language: string, guidelines?: string[], providerName?: string): Promise<any> {
    const provider = this.providers.get(providerName || this.defaultProvider);
    
    if (!provider) {
      throw new Error(`AI provider not available: ${providerName || this.defaultProvider}`);
    }

    return provider.reviewCode(code, language, guidelines);
  }

  getAvailableProviders(): string[] {
    return Array.from(this.providers.keys());
  }
}