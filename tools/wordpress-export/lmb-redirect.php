<?php
/**
 * Plugin Name: Lasting Media Booking Link Redirects
 * Description: Keeps booking links in customers' old emails working after the booking plugin is retired. Sends /manage-booking/?lmb_token=X and /booking-confirmed/?lmb_token=X to the new portal's private booking page, and ?lmb_ics=X to the calendar file. Install as a must-use plugin (wp-content/mu-plugins/), so it keeps working with the booking plugin deactivated.
 * Version: 1.0.0
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Where the new portal lives. No trailing slash.
if ( ! defined( 'LMB_PORTAL_URL' ) ) {
	define( 'LMB_PORTAL_URL', 'https://review.lastingmedia.com' );
}

add_action( 'init', function () {
	// Tokens are 64 characters at most, letters and digits; anything else is not one of ours.
	$clean = function ( $v ) {
		$v = is_string( $v ) ? $v : '';
		return preg_match( '/^[A-Za-z0-9_-]{8,64}$/', $v ) ? $v : '';
	};

	$ics = isset( $_GET['lmb_ics'] ) ? $clean( wp_unslash( $_GET['lmb_ics'] ) ) : '';
	if ( $ics ) {
		wp_redirect( LMB_PORTAL_URL . '/api/booking/' . rawurlencode( $ics ) . '/ics', 302, 'LMB' ); // phpcs:ignore WordPress.Security.SafeRedirect
		exit;
	}

	$token = isset( $_GET['lmb_token'] ) ? $clean( wp_unslash( $_GET['lmb_token'] ) ) : '';
	if ( $token ) {
		wp_redirect( LMB_PORTAL_URL . '/booking/' . rawurlencode( $token ), 302, 'LMB' ); // phpcs:ignore WordPress.Security.SafeRedirect
		exit;
	}
}, 1 );
