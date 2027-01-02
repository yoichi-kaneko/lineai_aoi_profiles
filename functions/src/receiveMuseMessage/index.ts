import { Firestore } from "@google-cloud/firestore";
import * as functions from "@google-cloud/functions-framework";
import { createReceiveMuseMessageHandler } from "./handler";

const firestore = new Firestore();

functions.http("receiveMuseMessage", createReceiveMuseMessageHandler({ firestore }));
