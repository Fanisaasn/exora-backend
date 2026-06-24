const express = require('express');
const router = express.Router();
const eventController = require('../controllers/eventController');
// const { authenticateToken } = require('../middleware/auth'); // Jika menggunakan JWT

router.get('/events', eventController.getAllEvents);
router.get('/sync', eventController.getSyncData);
router.post('/events', eventController.createEvent);
router.post('/events/join', eventController.joinEvent);
router.post('/events/:id/join', eventController.joinEvent);
router.post('/events/:id/register', eventController.joinEvent);
router.get('/events/user/:email', eventController.getJoinedEvents);
router.put('/events/:id', eventController.updateEvent);
router.put('/events/:id/cancel', eventController.cancelEvent);
router.patch('/events/:id/cancel', eventController.cancelEvent);
router.post('/events/:id/cancel', eventController.cancelEvent);
router.delete('/events', eventController.deleteEvent);
router.delete('/events/delete', eventController.deleteEvent);
router.post('/events/delete', eventController.deleteEvent);
router.all('/events/delete/:id', eventController.deleteEvent);
router.all('/events/:id/delete', eventController.deleteEvent);
router.delete('/events/:id', eventController.deleteEvent);
router.delete('/event/:id', eventController.deleteEvent);
router.all('/event/:id/delete', eventController.deleteEvent);
router.all('/event/delete/:id', eventController.deleteEvent);
router.all('/delete-event/:id', eventController.deleteEvent);
router.post('/delete-event', eventController.deleteEvent);
router.delete('/delete-event', eventController.deleteEvent);
router.get('/events/:id/participants', eventController.getEventParticipants);

module.exports = router;
