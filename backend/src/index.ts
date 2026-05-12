import express, { Request, Response } from 'express';
import cors from 'cors';
import http from 'http';
import { Server } from 'socket.io';
import dotenv from 'dotenv';
import { ScheduleController } from './controllers/scheduleController';
import logger from './lib/logger';

dotenv.config();

const app = express();
const port = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "DELETE"]
  }
});

// Initialize Controller
const scheduleController = new ScheduleController(io);

// Basic Health Check
app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
app.get('/schedule', (req, res) => scheduleController.getSchedule(req, res));
app.post('/schedule/drag', (req, res) => scheduleController.dragOperation(req, res));
app.post('/schedule/batch-drag', (req, res) => scheduleController.batchDragOperations(req, res));
app.delete('/schedule/operation/:id', (req, res) => scheduleController.deleteOperation(req, res));
app.post('/schedule/clear', (req, res) => scheduleController.clearSchedule(req, res));
app.post('/schedule/import', (req, res) => scheduleController.importSchedule(req, res));

io.on('connection', (socket) => {
  logger.info('A user connected');
  socket.on('disconnect', () => {
    logger.info('User disconnected');
  });
});

server.listen(port, () => {
  logger.info(`Backend server running on port ${port}`);
});
