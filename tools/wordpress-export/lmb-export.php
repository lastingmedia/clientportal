<?php
/**
 * Plugin Name: Lasting Media Booking Exporter
 * Description: Read-only. Adds Tools > Export Studio Data, which downloads one JSON file with every studio, hour, engineer, add-on, booking, charge and setting from the Lasting Media Booking plugin, for importing into the new portal. Changes nothing. Secrets (Stripe keys, Google tokens) are never included. Deactivate and delete it afterwards.
 * Version: 1.0.0
 * Requires PHP: 7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class LMB_Studio_Exporter {

	const FORMAT = 'lmb-export-v1';

	// Settings that are safe and useful to carry over. Anything not listed here is left behind on purpose, so a secret added to the
	// plugin later can never leak into the file.
	private static $setting_keys = array(
		'buffer_minutes', 'public_hold_minutes', 'overtime_rate_cents', 'overtime_threshold_minutes', 'closeout_sanity_cents',
		'daily_summary_hour', 'reminder_count', 'reminder_interval_hours', 'balance_morning_hour', 'reminder_5day', 'reminder_day_before',
		'reminder_morning', 'engineer_invite_busy', 'consent_version', 'studio_address', 'google_calendar_id',
		'alert_emails', 'manager_emails', 'escalation_emails', 'from_email', 'from_name',
	);

	public static function hooks() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_lmb_export_studio', array( __CLASS__, 'download' ) );
	}

	public static function menu() {
		add_management_page( 'Export Studio Data', 'Export Studio Data', 'manage_options', 'lmb-export-studio', array( __CLASS__, 'page' ) );
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		global $wpdb;
		$counts = array();
		foreach ( array( 'lmb_rooms', 'lmb_engineers', 'lmb_addons', 'lmb_bookings', 'lmb_booking_charges' ) as $t ) {
			$name = $wpdb->prefix . $t;
			$counts[ $t ] = self::table_exists( $name ) ? (int) $wpdb->get_var( "SELECT COUNT(*) FROM `{$name}`" ) : null;
		}
		?>
		<div class="wrap">
			<h1>Export Studio Data</h1>
			<p>Downloads one JSON file for the new portal's importer. This only reads; nothing on this site changes. Time zone of this site: <strong><?php echo esc_html( wp_timezone_string() ); ?></strong> (the portal's <code>STUDIO_TIMEZONE</code> must match).</p>
			<table class="widefat" style="max-width:420px"><tbody>
				<?php foreach ( $counts as $t => $n ) : ?>
					<tr><td><?php echo esc_html( $t ); ?></td><td><?php echo null === $n ? '<em>missing</em>' : esc_html( (string) $n ); ?></td></tr>
				<?php endforeach; ?>
			</tbody></table>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<?php wp_nonce_field( 'lmb_export_studio' ); ?>
				<input type="hidden" name="action" value="lmb_export_studio">
				<?php submit_button( 'Download export' ); ?>
			</form>
			<p>The file contains customers' names, emails, phone numbers and private booking links. Keep it private and delete it once the import is done.</p>
		</div>
		<?php
	}

	private static function table_exists( $name ) {
		global $wpdb;
		return $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $name ) ) === $name;
	}

	private static function rows( $table ) {
		global $wpdb;
		$name = $wpdb->prefix . $table;
		if ( ! self::table_exists( $name ) ) {
			return array();
		}
		$rows = $wpdb->get_results( "SELECT * FROM `{$name}` ORDER BY 1", ARRAY_A );
		return is_array( $rows ) ? $rows : array();
	}

	public static function download() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'You do not have permission to do this.' );
		}
		check_admin_referer( 'lmb_export_studio' );

		$settings = get_option( 'lmb_settings', array() );
		$settings = is_array( $settings ) ? $settings : array();
		$keep     = array();
		foreach ( self::$setting_keys as $k ) {
			if ( array_key_exists( $k, $settings ) ) {
				$keep[ $k ] = $settings[ $k ];
			}
		}

		// Staff user ids appear in created_by / decided_by / engineers.user_id; carry their emails so the importer can name them.
		$user_ids = array();
		foreach ( array( 'lmb_engineers' => 'user_id', 'lmb_bookings' => 'decided_by', 'lmb_booking_charges' => 'created_by' ) as $t => $col ) {
			foreach ( self::rows( $t ) as $r ) {
				if ( ! empty( $r[ $col ] ) ) {
					$user_ids[ (int) $r[ $col ] ] = true;
				}
			}
		}
		$users = array();
		foreach ( array_keys( $user_ids ) as $id ) {
			$u = get_userdata( $id );
			if ( $u ) {
				$users[ (string) $id ] = $u->user_email;
			}
		}

		$out = array(
			'format'          => self::FORMAT,
			'exported_at'     => gmdate( 'c' ),
			'timezone'        => wp_timezone_string(),
			'plugin_version'  => defined( 'LMB_VERSION' ) ? LMB_VERSION : '',
			'site'            => home_url(),
			'rooms'           => self::rows( 'lmb_rooms' ),
			'availability'    => self::rows( 'lmb_availability_rules' ),
			'blackouts'       => self::rows( 'lmb_blackout_dates' ),
			'engineers'       => self::rows( 'lmb_engineers' ),
			'addons'          => self::rows( 'lmb_addons' ),
			'bookings'        => self::rows( 'lmb_bookings' ),
			'charges'         => self::rows( 'lmb_booking_charges' ),
			'events'          => self::rows( 'lmb_event_log' ),
			'settings'        => $keep,
			'user_emails'     => (object) $users,
		);

		$json = wp_json_encode( $out, JSON_UNESCAPED_UNICODE | JSON_PARTIAL_OUTPUT_ON_ERROR );
		if ( false === $json ) {
			wp_die( 'Could not build the export file.' );
		}
		nocache_headers();
		header( 'Content-Type: application/json; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="lmb-studio-export-' . gmdate( 'Ymd-His' ) . '.json"' );
		header( 'X-Content-Type-Options: nosniff' );
		echo $json; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON download
		exit;
	}
}

LMB_Studio_Exporter::hooks();
