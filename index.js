const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, MessageFlags } = require('discord.js');
const express = require('express');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const DB_FILE = path.join(__dirname, 'vouchers.json');

// DB 불러오기 함수
function loadVouchers() {
    if (!fs.existsSync(DB_FILE)) return {};
    try {
        return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (e) {
        return {};
    }
}

// DB 저장하기 함수
function saveVouchers(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// 웹 관리자 로그인 API
app.post('/api/login', (req, res) => {
    const { password } = req.body;
    if (password === process.env.ADMIN_PASSWORD) {
        res.json({ success: true });
    } else {
        res.status(401).json({ success: false, message: '비밀번호가 틀렸습니다.' });
    }
});

// 상품권 목록 조회 API
app.get('/api/vouchers', (req, res) => {
    const vouchers = loadVouchers();
    res.json(vouchers);
});

// 웹에서 직접 상품권 생성 API
app.post('/api/create', (req, res) => {
    const { code, amount } = req.body;
    if (!code || !amount) {
        return res.status(400).json({ success: false, message: '코드가 입력되지 않았습니다.' });
    }

    const vouchers = loadVouchers();
    if (vouchers[code]) {
        return res.status(400).json({ success: false, message: '이미 존재하는 코드입니다.' });
    }

    vouchers[code] = {
        amount: Number(amount),
        used: false,
        usedBy: null,
        usedAt: null
    };
    saveVouchers(vouchers);
    res.json({ success: true });
});

// 디스코드 봇 설정
const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages]
});

const commands = [
    new SlashCommandBuilder()
        .setName('발급')
        .setDescription('새로운 상품권을 발급합니다. (관리자 전용)')
        .addStringOption(option =>
            option.setName('코드').setDescription('상품권 코드').setRequired(true))
        .addIntegerOption(option =>
            option.setName('금액').setDescription('상품권 금액').setRequired(true)),
    new SlashCommandBuilder()
        .setName('사용')
        .setDescription('상품권 코드를 사용합니다.')
        .addStringOption(option =>
            option.setName('코드').setDescription('사용할 상품권 코드').setRequired(true))
].map(command => command.toJSON());

client.once('clientReady', async () => {
    console.log(`디스코드 봇 로그인 완료: ${client.user.tag}`);

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    try {
        await rest.put(
            Routes.applicationCommands(client.user.id),
            { body: commands },
        );
        console.log('슬래시 명령어 등록 완료!');
    } catch (error) {
        console.error('명령어 등록 에러:', error);
    }
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;

    const { commandName } = interaction;

    if (commandName === '발급') {
        if (interaction.user.id !== process.env.ADMIN_DISCORD_ID) {
            return interaction.reply({ content: '❌ 관리자만 사용할 수 있는 명령어입니다.', flags: [MessageFlags.Ephemeral] });
        }

        const code = interaction.options.getString('코드');
        const amount = interaction.options.getInteger('금액');

        const vouchers = loadVouchers();
        if (vouchers[code]) {
            return interaction.reply({ content: `❌ 이미 존재하는 코드입니다: \`${code}\``, flags: [MessageFlags.Ephemeral] });
        }

        vouchers[code] = {
            amount: amount,
            used: false,
            usedBy: null,
            usedAt: null
        };
        saveVouchers(vouchers);

        await interaction.reply({ content: `✅ **상품권 발급 성공!**\n- 코드: \`${code}\`\n- 금액: \`${amount.toLocaleString()}원\``, flags: [MessageFlags.Ephemeral] });
    }

    if (commandName === '사용') {
        const code = interaction.options.getString('코드');
        const vouchers = loadVouchers();

        if (!vouchers[code]) {
            return interaction.reply({ content: '❌ 존재하지 않거나 잘못된 상품권 코드입니다.', flags: [MessageFlags.Ephemeral] });
        }

        if (vouchers[code].used) {
            return interaction.reply({ content: `❌ 이미 사용된 상품권입니다. (사용자: <@${vouchers[code].usedBy}>)`, flags: [MessageFlags.Ephemeral] });
        }

        vouchers[code].used = true;
        vouchers[code].usedBy = interaction.user.id;
        vouchers[code].usedAt = new Date().toISOString();
        saveVouchers(vouchers);

        await interaction.reply({ content: `🎉 **상품권 사용 완료!**\n- 금액: \`${vouchers[code].amount.toLocaleString()}원\`이 정상적으로 처리되었습니다.`, flags: [MessageFlags.Ephemeral] });
    }
});

// 웹 서버 구동 (Railway 포트 자동 연동)
app.listen(PORT, () => {
    console.log(`웹 서버 실행 중: 포트 ${PORT}`);
});
