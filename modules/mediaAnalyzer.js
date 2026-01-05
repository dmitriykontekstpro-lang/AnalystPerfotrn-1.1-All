const fs = require('fs');
const path = require('path');
const Papa = require('papaparse');

// --- ХАК ДЛЯ ELECTRON ---
// Electron имеет Node.js среду, но pdf-parse (основанный на pdf.js)
// часто путает её с браузером. Настраиваем pdfjs-dist напрямую.
try {
    // Пытаемся настроить внутренний pdfjs-dist, если он доступен
    const pdfjs = require('pdfjs-dist');
    if (pdfjs.GlobalWorkerOptions) {
        pdfjs.GlobalWorkerOptions.disableWorker = true;
        pdfjs.GlobalWorkerOptions.workerSrc = ''; // Пустая строка, чтобы не было запроса к 'true'
    }
} catch (e) {
    console.warn('Could not configure pdfjs-dist directly:', e);
}

// На всякий случай дублируем в глобальную область (для старых версий)
if (typeof window !== 'undefined') {
    window.PDFJS = window.PDFJS || {};
    window.PDFJS.disableWorker = true;
    window.PDFJS.workerSrc = '';
}

const pdf = require('pdf-parse');
const mediaPrompt = require('./prompts/mediaAnalysis');

/**
 * Модуль для анализа медиа-файлов (Изображения, PDF)
 */
class MediaAnalyzer {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
        this.openaiKey = config.openai?.apiKey || null;
    }

    checkApiKey() {
        if (!this.openaiKey) {
            throw new Error('OpenAI API ключ не настроен');
        }
    }

    /**
     * Запрос к OpenAI
     * Мы НЕ используем response_format: 'json_object', чтобы AI мог вернуть CSV
     */
    async callOpenAI(messages, model = 'gpt-4o', maxTokens = 4096) {
        this.checkApiKey();

        try {
            const response = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.openaiKey}`
                },
                body: JSON.stringify({
                    model,
                    messages,
                    temperature: 0.1, // Низкая температура для точности
                    max_tokens: maxTokens
                })
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
            }

            const data = await response.json();
            return data.choices[0].message.content;
        } catch (error) {
            // Обработка сетевых ошибок (fetch failed) для повторных попыток на уровне выше
            throw error;
        }
    }

    /**
     * Анализ изображения (JPG, PNG)
     */
    async analyzeImage(filePath) {
        try {
            const buffer = fs.readFileSync(filePath);
            const base64Image = buffer.toString('base64');
            const mimeType = path.extname(filePath).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';

            // Генерируем промпт, подменяя требование JSON на CSV
            const basePrompt = mediaPrompt.createMediaUserPrompt('image');
            const systemPrompt = this.getSystemPrompt();

            const messages = [
                { role: 'system', content: systemPrompt },
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: "Analyze this image. If there is a table, extract it as CSV." },
                        {
                            type: 'image_url',
                            image_url: {
                                url: `data:${mimeType};base64,${base64Image}`,
                                detail: 'high'
                            }
                        }
                    ]
                }
            ];

            this.logger.info(`Analyzing image: ${path.basename(filePath)}`);
            const responseText = await this.callOpenAI(messages);
            return this.processResponse(responseText);

        } catch (error) {
            this.logger.error(`Error analyzing image: ${error.message}`);
            throw error;
        }
    }

    /**
     * Анализ PDF документа
     */
    async analyzePdf(filePath) {
        try {
            const dataBuffer = fs.readFileSync(filePath);

            // Используем pdf-parse для извлечения сырого текста
            const data = await pdf(dataBuffer);
            const textContent = data.text;

            if (!textContent || textContent.length < 10) {
                this.logger.warning('PDF seems to be empty or a scan (no text layer).');
            }

            // Ограничиваем длину текста, чтобы не превысить лимит контекста
            // 100,000 символов ~ 25k токенов, GPT-4o переварит легко
            const truncatedText = textContent.substring(0, 100000);

            const messages = [
                { role: 'system', content: this.getSystemPrompt() },
                {
                    role: 'user',
                    content: `Analyze this document text. Extract any tables as CSV.\n\nDOCUMENT TEXT:\n${truncatedText}`
                }
            ];

            this.logger.info(`Analyzing PDF: ${path.basename(filePath)} (${data.numpages} pages)`);
            const responseText = await this.callOpenAI(messages);
            return this.processResponse(responseText);

        } catch (error) {
            this.logger.error(`Error analyzing PDF: ${error.message}`);
            if (error.message.includes('worker') || error.message.includes('fake')) {
                this.logger.warning('Debug: PDF Worker issue detected.');
            }
            throw error;
        }
    }

    /**
     * Системный промпт, настроенный на CSV
     * CSV тратит в 2-3 раза меньше токенов, чем JSON
     */
    getSystemPrompt() {
        return `
You are an advanced OCR and Data Extraction AI.
Your goal is to extract structured data from images or documents.

RULES:
1. If the document contains a TABLE, extract it strictly as CSV (Semicolon ';' delimited).
   - Enclose the CSV in \`\`\`csv ... \`\`\` block.
   - Use English snake_case for headers.
   - Handle complex multi-line headers by flattening them.
   - Ensure specific data types: 'date', 'clicks' (number), 'ctr' (percentage/number), 'cpc' (number).

2. Provide a brief textual SUMMARY of the document content.

3. Your RESPONSE FORMAT must be exactly like this:

SUMMARY: <Detailed summary of the document>

\`\`\`csv
date;campaign_name;impressions;clicks;ctr;cost;cpc
2023-01-01;Campaign A;1000;50;5.0;200;4.0
\`\`\`

If NO table is found, return the SUMMARY and a block: \`\`\`csv\nNO_TABLE\n\`\`\`
`;
    }

    /**
     * Парсинг ответа (CSV -> Object)
     */
    processResponse(text) {
        try {
            const result = {
                table_data: null,
                has_table: false,
                text_content: "",
                csv_content: ""
            };

            // 1. Извлекаем Summary
            const summaryMatch = text.match(/SUMMARY:([\s\S]*?)(```|$)/i);
            if (summaryMatch) {
                result.text_content = summaryMatch[1].trim();
            } else {
                result.text_content = text.split('```')[0].trim();
            }

            // 2. Извлекаем CSV
            const csvMatch = text.match(/```csv([\s\S]*?)```/i);
            if (csvMatch) {
                const rawCsv = csvMatch[1].trim();

                if (rawCsv.includes('NO_TABLE')) {
                    result.has_table = false;
                } else {
                    result.csv_content = rawCsv;

                    // Парсим CSV в JSON объект
                    const parsed = Papa.parse(rawCsv, {
                        header: true,
                        skipEmptyLines: true,
                        delimiter: ";" // Важно: использовали ; в промпте
                    });

                    if (parsed.data && parsed.data.length > 0) {
                        result.has_table = true;
                        result.table_data = parsed.data;
                    }
                }
            }

            return result;
        } catch (error) {
            throw new Error(`Failed to parse AI response: ${error.message}`);
        }
    }
}

module.exports = MediaAnalyzer;
