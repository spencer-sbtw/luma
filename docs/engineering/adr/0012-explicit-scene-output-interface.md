# ADR 0012 - Explicit scene output interface

## Context

The receive interface and playback socket are independent. Windows can select a VPN or Wi-Fi route for multicast even while a show receiver is on Ethernet. The reported bench symptom is playback visible on another Wi-Fi laptop but not on the Ethernet node.

## Decision

The operator enters the local IPv4 address of the output adapter in Scenes before arming. The OS must successfully bind a source socket to that address, and multicast explicitly sets the IPv4 outgoing interface. No wildcard or auto fallback is allowed. Destination, priority and interface are checked together for arming, playing and resuming; confirmations display all three. No output on arm, program load or startup. Missing legacy IPC fields fail closed. The interface is not persisted in a venue show and is independent of the receive interface.

## Verification

Tests bind the loopback socket without transmitting, reject missing/invalid interface addresses, and exercise arm/play/resume with a simulated sender. Physical node interoperability and output timing are still not established; offline bench testing only.
