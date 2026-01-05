const { app, BrowserWindow, Tray, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
let tray;

// Загрузка конфигурации
function loadConfig() {
    const configPath = path.join(__dirname, 'config', 'default.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

    // Попытка загрузить .env файл если существует
    const envPath = path.join(__dirname, '.env');
    if (fs.existsSync(envPath)) {
        const envContent = fs.readFileSync(envPath, 'utf8');
        envContent.split('\n').forEach(line => {
            const [key, value] = line.split('=');
            if (key && value) {
                if (key.trim() === 'SUPABASE_URL') config.supabase.url = value.trim();
                if (key.trim() === 'SUPABASE_ANON_KEY') config.supabase.anonKey = value.trim();
                if (key.trim() === 'OPENAI_API_KEY') config.openai.apiKey = value.trim();
                if (key.trim() === 'TABLE_NAME') config.supabase.tableName = value.trim();
            }
        });
    }

    return config;
}

function createWindow() {
    const config = loadConfig();

    mainWindow = new BrowserWindow({
        width: config.app.windowWidth,
        height: config.app.windowHeight,
        minWidth: config.app.minWidth,
        minHeight: config.app.minHeight,
        icon: path.join(__dirname, 'assets', 'icon.png'),
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        },
        frame: true,
        backgroundColor: '#0f0f1a'
    });

    mainWindow.loadFile('index.html');

    // Обработка закрытия окна - сворачивание в трей
    mainWindow.on('close', (event) => {
        if (!app.isQuitting) {
            event.preventDefault();
            mainWindow.hide();
        }
        return false;
    });

    // Обработка минимизации - сворачивание в трей
    mainWindow.on('minimize', (event) => {
        event.preventDefault();
        mainWindow.hide();
    });
}

function createTray() {
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    tray = new Tray(iconPath);

    const contextMenu = Menu.buildFromTemplate([
        {
            label: 'Показать приложение',
            click: () => {
                mainWindow.show();
            }
        },
        {
            label: 'Выход',
            click: () => {
                app.isQuitting = true;
                app.quit();
            }
        }
    ]);

    tray.setToolTip('Supabase Telegram Analyzer');
    tray.setContextMenu(contextMenu);

    // Двойной клик по трею - показать окно
    tray.on('double-click', () => {
        mainWindow.show();
    });
}

app.whenReady().then(() => {
    createWindow();
    createTray();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// IPC handlers для коммуникации с renderer процессом
ipcMain.handle('get-config', () => {
    return loadConfig();
});

ipcMain.handle('save-config', (event, newConfig) => {
    const configPath = path.join(__dirname, 'config', 'default.json');
    fs.writeFileSync(configPath, JSON.stringify(newConfig, null, 2));
    return { success: true };
});
